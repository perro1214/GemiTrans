import { buildTranslationPrompt, buildBatchPrompt, stripLeadingRoleParen, parseBatchResponse, stopFallback } from './translation.js';

/**
 * Gemini API クライアント
 * テキスト翻訳のためのAPI通信を担当
 */

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-2.0-flash';

// リトライ設定
const MAX_RETRIES = 3;
const RETRY_BASE_DELAY = 1000; // 1秒
const RETRYABLE_STATUS_CODES = [429, 500, 503];
const REQUEST_TIMEOUT_MS = 30000;

// バッチ設定
const MAX_BATCH_CHARS = 3000; // バッチあたり最大文字数

function estimateMaxOutputTokens(promptLength) {
  return Math.max(128, Math.min(8192, Math.ceil(promptLength * 2) + 256));
}

// 未完の応答は部分的な訳文として採用しない（キャッシュ汚染も防ぐ）。
function readCompleteTranslation(data) {
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') {
    throw new Error(`Gemini translation incomplete: ${candidate?.finishReason || 'missing candidate'}`);
  }
  const text = (candidate.content?.parts || [])
    .filter(part => !part.thought && typeof part.text === 'string')
    .map(part => part.text).join('');
  if (!text.trim()) throw new Error('翻訳結果の取得に失敗しました');
  return text;
}

const LEAKED_TRANSLATION_MARKER_RE = /<\/?(?:translation|link|body|button|h[1-6]|heading|label|caption|option|tab|menu[-_ ]?item|selection|em|emphasis|strong|code|title|header|footer|nav|aside|list[-_ ]?item|quote|table[-_ ]?header|table[-_ ]?cell|term|definition|summary|citation)(?:@group-\d+)?(?:\s+[^>]*)?>/i;
const LEAKED_PAREN_ROLE_RE = /\((?:translation|link|body|button|h[1-6]|heading|label|caption|option|tab|menu[-_ ]?item|selection|em|emphasis|strong|code|title|header|footer|nav|aside|list[-_ ]?item|quote|table[-_ ]?header|table[-_ ]?cell|term|definition|summary|citation)(?:@group-\d+)?\)/i;

function isValidTranslatedText(value) {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (LEAKED_TRANSLATION_MARKER_RE.test(trimmed)) return false;
    if (LEAKED_PAREN_ROLE_RE.test(trimmed)) return false;
    if (/^<?\s*translation\s*>?$/i.test(trimmed)) return false;
    return true;
}

// Only unwrap a complete role/translation envelope, never arbitrary inner HTML.
function normalizeTranslation(value) {
    if (typeof value !== 'string') return null;
    let text = stripLeadingRoleParen(value.trim());
    const envelope = text.match(/^<(translation|link|body|button|h[1-6]|heading|label|caption|option|tab|menu[-_ ]?item|selection|em|emphasis|strong|code|title|header|footer|nav|aside|list[-_ ]?item|quote|table[-_ ]?header|table[-_ ]?cell|term|definition|summary|citation)(?:@group-\d+)?>\s*([\s\S]*?)\s*<\/\1(?:@group-\d+)?>$/i);
    if (envelope) text = stripLeadingRoleParen(envelope[2].trim());
    return isValidTranslatedText(text) ? text : null;
}
function diagnose(options, event, detail) {
    options.onDiagnostic?.({ event, ...detail });
}

async function mapTranslations(items, task) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      try { results[i] = await task(items[i], i); }
      catch (error) { if (error.name !== 'StaleTranslationError') stopFallback(error); results[i] = null; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker));
  return results;
}

// 絵文字マスキング: 翻訳前に絵文字をプレースホルダーに置換して保護する
const EMOJI_MASK_RE = /[\u{1F000}-\u{1FFFF}\u{20000}-\u{2FFFF}\u2600-\u27BF\u2B00-\u2BFF\uFE00-\uFE0F\u20E3\u200D\u{1F3FB}-\u{1F3FF}]+/gu;

function maskEmojis(text) {
  const map = [];
  const masked = text.replace(EMOJI_MASK_RE, match => {
    const token = `\uE000${map.length}\uE001`;
    map.push(match);
    return token;
  });
  return { masked, map };
}

function unmaskEmojis(text, map) {
  if (map.length === 0) return text;
  return text.replace(/\uE000(\d+)\uE001/g, (_, i) => map[+i] ?? _);
}

/**
 * 指数バックオフ付きリトライでfetchを実行する
 * @param {string} url
 * @param {RequestInit} options
 * @param {number} maxRetries
 * @returns {Promise<Response>}
 */
async function fetchWithRetry(url, options, maxRetries = MAX_RETRIES) {
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await (options.requestFetch || fetch)(url, {
        ...options,
        signal: controller.signal
      }, REQUEST_TIMEOUT_MS);

      clearTimeout(timeoutId);

      if (response.ok) {
        return response;
      }

      // リトライ可能なステータスコードかチェック
      if (RETRYABLE_STATUS_CODES.includes(response.status) && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        const retryAfter = response.headers.get('Retry-After');
        const waitTime = retryAfter ? parseInt(retryAfter) * 1000 : delay;
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }

      // リトライ不可のエラー
      const errorData = await response.json().catch(() => ({}));
      const errorMessage = errorData?.error?.message || response.statusText || `モデルが見つかりません（${response.status}）`;
      throw Object.assign(new Error(`Gemini API Error (${response.status}): ${errorMessage}`), { status: response.status });
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      // ネットワークエラーの場合もリトライ
      if ((error.name === 'TypeError' || error.name === 'AbortError') && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      if (error.name === 'AbortError') {
        throw new Error(`Gemini API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }

      throw error;
    }
  }

  throw lastError;
}

/**
 * Gemini APIを使用してテキストを翻訳する
 * @param {string} text - 翻訳するテキスト
 * @param {string} targetLang - 翻訳先の言語
 * @param {string} apiKey - Gemini API キー
 * @param {string} [model] - 使用するモデル名
 * @param {Function|null} [onUsage]
 * @param {{role?: string, pageContext?: {title?: string, hostname?: string, pageLang?: string}|null}} [options]
 * @returns {Promise<string>} 翻訳されたテキスト
 */
export async function translateText(text, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  if (!text || !text.trim()) {
    return text;
  }

  const url = `${GEMINI_API_BASE}/${model}:generateContent?key=${apiKey}`;

  const { masked, map } = maskEmojis(text);
  const prompt = buildTranslationPrompt(masked, targetLang, options);
  const maxOutputTokens = estimateMaxOutputTokens(prompt.length);

  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: prompt
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      topP: 0.95,
      maxOutputTokens
    }
  };

  const response = await fetchWithRetry(url, {
    requestFetch: options.requestFetch,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestBody)
  });

  const data = await response.json();

  if (onUsage && data.usageMetadata) {
    onUsage({
      inputTokens: data.usageMetadata.promptTokenCount || 0,
      outputTokens: data.usageMetadata.candidatesTokenCount || 0
    });
  }

  const translatedText = readCompleteTranslation(data);
  const normalized = normalizeTranslation(unmaskEmojis(translatedText.trim(), map));
  if (!normalized) throw new Error('Gemini translation format invalid');
  return normalized;
}

/**
 * テキストの配列を文字数ベースで動的にバッチ分割する
 * @param {string[]} texts - テキストの配列
 * @param {number} maxChars - バッチあたりの最大文字数
 * @returns {string[][]} バッチに分割されたテキスト配列
 */
export function splitIntoBatches(texts, maxChars = MAX_BATCH_CHARS) {
  const batches = [];
  let currentBatch = [];
  let currentLength = 0;

  for (const text of texts) {
    const textLength = text.length + 7; // [SEP] の長さを加算

    if (currentBatch.length > 0 && currentLength + textLength > maxChars) {
      batches.push(currentBatch);
      currentBatch = [];
      currentLength = 0;
    }

    currentBatch.push(text);
    currentLength += textLength;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}

/**
 * テキストの配列をバッチで翻訳する
 * 番号付きフォーマットで一括送信し、パースできなかった項目のみ並列で個別翻訳する
 * @param {string[]} texts - 翻訳するテキストの配列
 * @param {string} targetLang - 翻訳先の言語
 * @param {string} apiKey - Gemini API キー
 * @param {string} [model] - 使用するモデル名
 * @returns {Promise<string[]>} 翻訳されたテキストの配列
 */
export async function translateBatch(texts, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  if (!texts || texts.length === 0) return [];

  const roles = Array.isArray(options.roles) ? options.roles : [];
  const pageContext = options.pageContext || null;

  // UIの「無制限」でもAPIの出力予算を超える巨大なバッチは送らない。
  const chunks = splitIntoBatches(texts, MAX_BATCH_CHARS);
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

  // 1件のみの場合は通常翻訳
  if (texts.length === 1) {
    try {
      return [await translateText(texts[0], targetLang, apiKey, model, onUsage, {
        requestFetch: options.requestFetch, role: roles[0],
        pageContext
      })];
    } catch (e) {
      stopFallback(e);
      // エラー時は null を返し、呼び出し側で処理させる
      return [null];
    }
  }

  const url = `${GEMINI_API_BASE}/${model}:generateContent?key=${apiKey}`;

  // 各テキストの絵文字をマスクしてからバッチプロンプトを構築
  const emojiMasks = texts.map(t => maskEmojis(t));
  const maskedTexts = emojiMasks.map(m => m.masked);
  const batchPrompt = buildBatchPrompt(maskedTexts, targetLang, { roles, pageContext });
  const batchMaxOutputTokens = estimateMaxOutputTokens(batchPrompt.length);

  try {
    // 番号付きフォーマットでバッチリクエスト
    const response = await fetchWithRetry(url, {
      requestFetch: options.requestFetch,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: batchPrompt }] }],
        generationConfig: { temperature: 0.1, topP: 0.95, maxOutputTokens: batchMaxOutputTokens }
      })
    });

    const data = await response.json();

    if (onUsage && data.usageMetadata) {
      onUsage({
        inputTokens: data.usageMetadata.promptTokenCount || 0,
        outputTokens: data.usageMetadata.candidatesTokenCount || 0
      });
    }

    const responseText = readCompleteTranslation(data);
    const parsed = parseBatchResponse(responseText, texts.length).map(
      (r, i) => r !== null ? normalizeTranslation(unmaskEmojis(r, emojiMasks[i].map)) : null
    );

    diagnose(options, 'batch-response', { finishReason: data.candidates?.[0]?.finishReason || 'missing', requested: texts.length, accepted: parsed.filter(Boolean).length });

    // 出力形式が不正な項目も再翻訳する。
    const missIndices = parsed.reduce((acc, r, i) => {
      if (r === null) acc.push(i);
      return acc;
    }, []);

    if (missIndices.length === 0) return parsed;

    let missResults;
    if (missIndices.length > 10) {
      // Dense short-label batches can lose output formatting. Retry small groups
      // before making potentially hundreds of single-item requests.
      missResults = [];
      for (let start = 0; start < missIndices.length; start += 10) {
        const indices = missIndices.slice(start, start + 10);
        missResults.push(...await translateBatch(indices.map(i => texts[i]), targetLang, apiKey, model, onUsage,
          { ...options, roles: indices.map(i => roles[i]) }));
      }
    } else missResults = await mapTranslations(missIndices, i =>
      translateText(texts[i], targetLang, apiKey, model, onUsage, {
        requestFetch: options.requestFetch, role: roles[i], pageContext
      })
    );
    missIndices.forEach((origIdx, j) => { parsed[origIdx] = missResults[j]; });
    return parsed;

  } catch (e) {
    stopFallback(e);
    diagnose(options, 'batch-failed', { requested: texts.length, reason: /incomplete/.test(e.message) ? 'incomplete-response' : 'request-or-format-error' });
    // 打ち切り時は途中まである項目も捨て、各原文を最初から訳す。
    return mapTranslations(texts, (text, i) =>
      translateText(text, targetLang, apiKey, model, onUsage, {
        requestFetch: options.requestFetch, role: roles[i], pageContext
      })
    );
  }
}

/**
 * APIキーの有効性をテストする
 * @param {string} apiKey - テストするAPIキー
 * @param {string} [model] - 使用するモデル名
 * @returns {Promise<boolean>} 有効な場合true
 */
export async function testApiKey(apiKey, model) {
  try {
    const result = await translateText('Hello', '日本語', apiKey, model || DEFAULT_MODEL);
    return !!result;
  } catch (e) {
    throw e;
  }
}
