import { buildTranslationPrompt, buildBatchPrompt, parseBatchResponse as parseNumbered } from './translation.js';

/**
 * ロリポップ！AI Gateway クライアント
 * 許可された公開モデルIDをOpenAI互換APIへそのまま送信する。
 */
const API_BASE = 'https://ai-gateway.lolipop.jp/v1';
export const LOLIPOP_MODELS_URL = `${API_BASE}/models`;
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 30000;
const MAX_BATCH_CHARS = 3000;
const RETRYABLE_STATUS_CODES = [408, 429, 500, 502, 503, 504];

function retryDelay(response, attempt) {
  const fallback = 1000 * Math.pow(2, attempt);
  const value = response?.headers?.get('Retry-After');
  if (!value) return fallback;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : fallback;
}

async function fetchWithRetry(url, options, maxRetries = MAX_RETRIES) {
  const { requestFetch = fetch, ...init } = options;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await requestFetch(url, { ...init, signal: controller.signal }, REQUEST_TIMEOUT_MS);
      if (response.ok) return response;
      if (RETRYABLE_STATUS_CODES.includes(response.status) && attempt < maxRetries) {
        clearTimeout(timeoutId);
        await new Promise(resolve => setTimeout(resolve, retryDelay(response, attempt)));
        continue;
      }
      const data = await response.json().catch(() => ({}));
      const code = data?.error?.code;
      const detail = data?.error?.message || data?.message || response.statusText || `HTTP ${response.status}`;
      const error = new Error(`ロリポップ！AI Gateway API Error (${response.status}${code ? ` / ${code}` : ''}): ${detail}`);
      error.status = response.status;
      throw error;
    } catch (error) {
      if ((error.name === 'TypeError' || error.name === 'AbortError') && attempt < maxRetries) {
        clearTimeout(timeoutId);
        await new Promise(resolve => setTimeout(resolve, retryDelay(null, attempt)));
        continue;
      }
      if (error.name === 'AbortError') {
        throw new Error(`ロリポップ！AI Gateway API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

export async function listModels(apiKey) {
  if (!apiKey?.trim()) throw new Error('ロリポップ！AI GatewayのAPIキーを入力してください');
  const response = await fetchWithRetry(LOLIPOP_MODELS_URL, {
    method: 'GET', headers: { 'Authorization': `Bearer ${apiKey}` }
  }, 1);
  const data = await response.json();
  const models = Array.isArray(data.data)
    ? [...new Set(data.data.map(model => model?.id).filter(id => typeof id === 'string' && id.trim()))]
    : [];
  if (!models.length) throw new Error('利用可能なモデルがありません。Gateway側のモデル許可設定を確認してください');
  return models;
}

async function callLolipop(apiKey, model, prompt, onUsage, requestFetch) {
  if (!model) throw new Error('ロリポップ！AI Gatewayのモデル一覧を取得してモデルを選択してください');
  const response = await fetchWithRetry(`${API_BASE}/chat/completions`, {
    requestFetch,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    // パラメーターの対応範囲はモデルごとに異なるため、最小の互換リクエストを使う。
    // 出力上限はGatewayの既定値(4096)を使い、大きな入力はバッチ分割する。
    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] })
  });
  const data = await response.json();
  if (onUsage && data.usage) {
    onUsage({
      inputTokens: data.usage.prompt_tokens || 0,
      outputTokens: data.usage.completion_tokens || 0,
      model: data.model || model
    });
  }
  const choice = data.choices?.[0];
  if (choice?.finish_reason && choice.finish_reason !== 'stop') {
    throw new Error(`ロリポップ！AI Gateway translation incomplete: ${choice.finish_reason}`);
  }
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('ロリポップ！AI Gatewayから翻訳テキストを取得できませんでした');
  }
  return content;
}

const ROLE_MARKER = '(?:translation|link|body|button|h[1-6]|heading|label|caption|option|tab|menu[-_ ]?item|selection|em|emphasis|strong|code|title|header|footer|nav|aside|list[-_ ]?item|quote|table[-_ ]?header|table[-_ ]?cell|term|definition|summary|citation)(?:@group-\\d+)?';
const LEADING_ROLE_MARKER = new RegExp(`^\\s*(?:\\(${ROLE_MARKER}\\)|<${ROLE_MARKER}>)\\s*`, 'i');
const TRAILING_ROLE_MARKER = new RegExp(`\\s*(?:\\(${ROLE_MARKER}\\)|</${ROLE_MARKER}>)\\s*$`, 'i');
const REMAINING_ROLE_MARKER = new RegExp(`(?:<\\/?${ROLE_MARKER}(?:\\s+[^>]*)?>|\\(${ROLE_MARKER}\\))`, 'i');

function cleanTranslation(value) {
  let text = value.trim();
  // モデルが返すUI役割のヒントは訳文ではない。グループ付きのヒントやタグ形式も除く。
  for (let i = 0; i < 3; i++) {
    const cleaned = text.replace(LEADING_ROLE_MARKER, '').replace(TRAILING_ROLE_MARKER, '').trim();
    if (cleaned === text) break;
    text = cleaned;
  }
  return text;
}

function diagnose(options, event, detail) {
  options.onDiagnostic?.({ event, ...detail });
}

function diagnoseError(options, error, model) {
  if (error.name !== 'StaleTranslationError') {
    diagnose(options, 'translation-error', { model, message: error.message, status: error.status || null });
  }
}

function parseBatchResponse(raw, count) {
  return parseNumbered(raw, count, text => {
    const value = cleanTranslation(text);
    return value && !REMAINING_ROLE_MARKER.test(value) ? value : null;
  });
}

export async function translateText(text, targetLang, apiKey, model, onUsage = null, options = {}) {
  if (!text || !text.trim()) return text;
  const result = await callLolipop(apiKey, model, buildTranslationPrompt(text, targetLang, options), onUsage, options.requestFetch);
  const cleaned = cleanTranslation(result);
  if (!cleaned || REMAINING_ROLE_MARKER.test(cleaned)) {
    throw new Error('ロリポップ！AI Gatewayの応答に翻訳用マーカーが残り、有効な訳文を取得できませんでした');
  }
  return cleaned;
}

export function splitIntoBatches(texts, maxChars = MAX_BATCH_CHARS) {
  const batches = [];
  let batch = [], length = 0;
  for (const text of texts) {
    if (batch.length && length + text.length + 7 > maxChars) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(text);
    length += text.length + 7;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

export async function translateBatch(texts, targetLang, apiKey, model, onUsage = null, options = {}) {
  if (!texts?.length) return [];
  const roles = Array.isArray(options.roles) ? options.roles : [];
  const pageContext = options.pageContext || null;
  const chunks = splitIntoBatches(texts);
  if (chunks.length > 1) {
    const result = [];
    let offset = 0;
    for (const chunk of chunks) {
      result.push(...await translateBatch(chunk, targetLang, apiKey, model, onUsage, {
        ...options, roles: roles.slice(offset, offset + chunk.length)
      }));
      offset += chunk.length;
    }
    return result;
  }

  let blocked = false;
  const single = async i => {
    try {
      return await translateText(texts[i], targetLang, apiKey, model, onUsage, {
        ...options, role: roles[i], pageContext
      });
    } catch (error) {
      diagnoseError(options, error, model);
      if (error.status === 401 || error.status === 403) blocked = true;
      return null;
    }
  };
  if (texts.length === 1) return [await single(0)];

  let parsed;
  try {
    const response = await callLolipop(apiKey, model, buildBatchPrompt(texts, targetLang, { roles, pageContext }), onUsage, options.requestFetch);
    parsed = parseBatchResponse(response, texts.length);
    diagnose(options, 'batch-response', { model, requested: texts.length, accepted: parsed.filter(Boolean).length });
  } catch (error) {
    diagnoseError(options, error, model);
    // HTTPエラーやページ遷移で不要になった処理を個別リクエストで繰り返さない。
    if (error.status || error.name === 'StaleTranslationError') return texts.map(() => null);
    parsed = texts.map(() => null);
  }
  const missing = parsed.flatMap((value, i) => value === null ? [i] : []);
  // 個別フォールバックは最大3件ずつ。全通信は背景側の共通キューを通る。
  for (let start = 0; !blocked && start < missing.length; start += 3) {
    const indices = missing.slice(start, start + 3);
    const values = await Promise.all(indices.map(single));
    indices.forEach((index, i) => { parsed[index] = values[i]; });
  }
  return parsed;
}

export async function testApiKey(apiKey, model) {
  const models = await listModels(apiKey);
  const selected = model || models[0];
  if (!models.includes(selected)) throw new Error('選択したモデルはこのAPIキーで利用できません。モデル一覧を再取得してください');
  return !!await translateText('Hello', '日本語', apiKey, selected);
}
