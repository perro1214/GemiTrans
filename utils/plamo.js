import { buildTranslationPrompt, stripLeadingRoleParen, completeChoice, translateNumbered } from './translation.js';

/**
 * PlaMo API クライアント
 * OpenAI互換APIで PlaMo モデルを呼び出す
 */

const PLAMO_API_BASE = 'https://api.platform.preferredai.jp/v1';
const PLAMO_CHAT_COMPLETIONS_URL = `${PLAMO_API_BASE}/chat/completions`;
export const DEFAULT_MODEL = 'plamo-2.0-prime';

const MAX_RETRIES = 3;
const RETRY_BASE_DELAY = 1000;
const RETRYABLE_STATUS_CODES = [408, 429, 500, 502, 503, 504];
const REQUEST_TIMEOUT_MS = 30000;

function estimateMaxTokens(promptLength) {
  return Math.max(128, Math.min(1536, Math.ceil(promptLength * 0.6) + 64));
}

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

      if (response.ok) return response;

      if (RETRYABLE_STATUS_CODES.includes(response.status) && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        const retryAfter = response.headers.get('Retry-After');
        const waitTime = retryAfter ? parseInt(retryAfter, 10) * 1000 : delay;
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }

      const errorData = await response.json().catch(() => ({}));
      const errorMessage = errorData?.error?.message || errorData?.message || response.statusText;
      throw Object.assign(new Error(`PlaMo API Error (${response.status}): ${errorMessage}`), { status: response.status });
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      if ((error.name === 'TypeError' || error.name === 'AbortError') && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      if (error.name === 'AbortError') {
        throw new Error(`PlaMo API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }

      throw error;
    }
  }

  throw lastError;
}

async function callPlaMo(apiKey, model, prompt, onUsage = null, requestFetch) {
  const maxTokens = estimateMaxTokens(prompt.length);
  const body = {
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    max_tokens: maxTokens
  };

  const response = await fetchWithRetry(PLAMO_CHAT_COMPLETIONS_URL, {
    requestFetch,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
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
  if (!content) throw new Error('PlaMo APIから応答がありませんでした');
  return content;
}

export async function translateText(text, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  if (!text || !text.trim()) return text;
  const prompt = buildTranslationPrompt(text, targetLang, options);
  const result = await callPlaMo(apiKey, model, prompt, onUsage, options.requestFetch);
  return stripLeadingRoleParen(result.trim());
}

export async function translateBatch(texts, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  return translateNumbered(texts, targetLang, options,
    prompt => callPlaMo(apiKey, model, prompt, onUsage, options.requestFetch),
    (text, opts) => translateText(text, targetLang, apiKey, model, onUsage, opts));
}

export async function testApiKey(apiKey, model) {
  try {
    const result = await translateText('Hello', '日本語', apiKey, model || DEFAULT_MODEL);
    return !!result;
  } catch (e) {
    throw e;
  }
}
