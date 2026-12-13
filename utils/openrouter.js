import { buildTranslationPrompt, stripLeadingRoleParen, completeChoice, translateNumbered } from './translation.js';

/**
 * OpenRouter API クライアント
 * OpenAI互換APIで各種モデルを呼び出す
 */

const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_MODEL = 'google/gemma-4-31b-it:free';

// リトライ設定
const MAX_RETRIES = 3;
const RETRY_BASE_DELAY = 1000;
const RETRYABLE_STATUS_CODES = [429, 500, 503];
const REQUEST_TIMEOUT_MS = 30000;

function estimateMaxTokens(promptLength) {
  return Math.max(128, Math.min(1536, Math.ceil(promptLength * 0.6) + 64));
}

/**
 * 指数バックオフ付きリトライでfetchを実行する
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

      if (RETRYABLE_STATUS_CODES.includes(response.status) && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        const retryAfter = response.headers.get('Retry-After');
        const waitTime = retryAfter ? parseInt(retryAfter) * 1000 : delay;
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }

      const errorData = await response.json().catch(() => ({}));
      const errorMessage = errorData?.error?.message || response.statusText;
      throw Object.assign(new Error(`OpenRouter API Error (${response.status}): ${errorMessage}`), { status: response.status });
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      if ((error.name === 'TypeError' || error.name === 'AbortError') && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      if (error.name === 'AbortError') {
        throw new Error(`OpenRouter API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }

      throw error;
    }
  }

  throw lastError;
}

/**
 * OpenRouter APIリクエストを送信する
 */
async function callOpenRouter(apiKey, model, prompt, onUsage = null, requestFetch) {
  const maxTokens = estimateMaxTokens(prompt.length);
  const body = {
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    max_tokens: maxTokens
  };

  const response = await fetchWithRetry(OPENROUTER_API_BASE, {
    requestFetch,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'X-Title': 'GemiTrans'
    },
    body: JSON.stringify(body)
  });

  const data = await response.json();

  if (onUsage && data.usage) {
    onUsage({
      inputTokens: data.usage.prompt_tokens || 0,
      outputTokens: data.usage.completion_tokens || 0
    });
  }

  const content = completeChoice(data);
  if (!content) {
    throw new Error('OpenRouter APIから応答がありませんでした');
  }

  return content;
}

/**
 * OpenRouter APIを使用してテキストを翻訳する
 * @param {{role?: string, pageContext?: object|null}} [options]
 */
export async function translateText(text, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  if (!text || !text.trim()) {
    return text;
  }

  const prompt = buildTranslationPrompt(text, targetLang, options);
  const result = await callOpenRouter(apiKey, model, prompt, onUsage, options.requestFetch);
  return stripLeadingRoleParen(result.trim());
}

/**
 * テキストの配列をバッチで翻訳する
 */
export async function translateBatch(texts, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  return translateNumbered(texts, targetLang, options,
    prompt => callOpenRouter(apiKey, model, prompt, onUsage, options.requestFetch),
    (text, opts) => translateText(text, targetLang, apiKey, model, onUsage, opts));
}

/**
 * APIキーの有効性をテストする
 */
export async function testApiKey(apiKey, model) {
  try {
    const result = await translateText('Hello', '日本語', apiKey, model || DEFAULT_MODEL);
    return !!result;
  } catch (e) {
    throw e;
  }
}
