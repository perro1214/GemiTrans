import { buildTranslationPrompt, stripLeadingRoleParen, completeChoice, translateNumbered } from './translation.js';

/**
 * NVIDIA API クライアント
 * OpenAI互換APIで各種モデルを呼び出す
 */

const NVIDIA_API_BASE = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const DEFAULT_MODEL = 'meta/llama-3.1-70b-instruct';

const MAX_RETRIES = 1;
const RETRY_BASE_DELAY = 1000;
const RETRYABLE_STATUS_CODES = [408, 429, 500, 502, 503, 504, 524];
const REQUEST_TIMEOUT_MS = 25000;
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
  if (!map || map.length === 0) return text;
  return text.replace(/\uE000(\d+)\uE001/g, (_, i) => map[+i] ?? _);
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

      if (response.ok) {
        return response;
      }

      if (RETRYABLE_STATUS_CODES.includes(response.status) && attempt < maxRetries) {
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        const retryAfter = response.headers.get('Retry-After');
        const waitTime = retryAfter ? parseInt(retryAfter, 10) * 1000 : delay;
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }

      const errorData = await response.json().catch(() => ({}));
      const errorMessage = errorData?.error?.message || errorData?.message || response.statusText;
      throw Object.assign(new Error(`NVIDIA API Error (${response.status}): ${errorMessage}`), { status: response.status });
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      if ((error.name === 'TypeError' || error.name === 'AbortError') && attempt < maxRetries) {
        if (error.name === 'AbortError') {
          throw new Error(`NVIDIA API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
        }
        const delay = RETRY_BASE_DELAY * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      if (error.name === 'AbortError') {
        throw new Error(`NVIDIA API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }

      throw error;
    }
  }

  throw lastError;
}

function estimateMaxTokens(promptLength) {
  return Math.max(192, Math.min(1024, Math.ceil(promptLength * 0.8) + 96));
}

async function callNvidia(apiKey, model, prompt, onUsage = null, requestFetch) {
  const maxTokens = estimateMaxTokens(prompt.length);
  const body = {
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    max_tokens: maxTokens
  };

  const response = await fetchWithRetry(NVIDIA_API_BASE, {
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
  if (!content) {
    throw new Error('NVIDIA APIから応答がありませんでした');
  }

  return content;
}

export async function translateText(text, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  if (!text || !text.trim()) {
    return text;
  }

  const { masked, map } = maskEmojis(text);
  const prompt = buildTranslationPrompt(masked, targetLang, options);
  const result = await callNvidia(apiKey, model, prompt, onUsage, options.requestFetch);
  return unmaskEmojis(stripLeadingRoleParen(result.trim()), map);
}

export async function translateBatch(texts, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  return translateNumbered(texts, targetLang, options,
    prompt => callNvidia(apiKey, model, prompt, onUsage, options.requestFetch),
    (text, opts) => translateText(text, targetLang, apiKey, model, onUsage, opts),
    maskEmojis, unmaskEmojis);
}

export async function testApiKey(apiKey, model) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch('https://integrate.api.nvidia.com/v1/models', {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message = errorData?.error?.message || errorData?.message || response.statusText;
      throw Object.assign(new Error(`NVIDIA API Error (${response.status}): ${message}`), { status: response.status });
    }

    const data = await response.json();
    const models = data.data || [];
    if (model && models.length > 0 && !models.some(m => m.id === model)) {
      throw new Error(`NVIDIA API Error (400): Model not available: ${model}`);
    }
    return models.length > 0 || response.ok;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error('NVIDIA API request timed out');
    }
    throw error;
  }
}
