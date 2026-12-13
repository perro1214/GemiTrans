import { buildTranslationPrompt, stripLeadingRoleParen, completeChoice, translateNumbered } from './translation.js';

/**
 * OpenCode Go API クライアント
 * OpenAI 互換 /chat/completions と Anthropic 互換 /messages をモデルごとに使い分ける
 */

const OPENCODE_GO_API_BASE = 'https://opencode.ai/zen/go/v1';
const OPENCODE_GO_CHAT_COMPLETIONS_URL = `${OPENCODE_GO_API_BASE}/chat/completions`;
const OPENCODE_GO_MESSAGES_URL = `${OPENCODE_GO_API_BASE}/messages`;
export const OPENCODE_GO_MODELS_URL = `${OPENCODE_GO_API_BASE}/models`;
export const DEFAULT_MODEL = 'qwen3.5-plus';

const MAX_RETRIES = 3;
const RETRY_BASE_DELAY = 1000;
const RETRYABLE_STATUS_CODES = [408, 429, 500, 502, 503, 504];
const REQUEST_TIMEOUT_MS = 30000;

function estimateMaxTokens(promptLength) {
  return Math.max(128, Math.min(1536, Math.ceil(promptLength * 0.6) + 64));
}

function usesMessagesEndpoint(model) {
  return String(model || '').toLowerCase().startsWith('minimax-');
}

async function readErrorMessage(response) {
  const text = await response.text().catch(() => '');
  if (!text) return response.statusText;
  try {
    const data = JSON.parse(text);
    return data?.error?.message || data?.message || text;
  } catch {
    return text;
  }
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
        const retryAfter = response.headers.get('Retry-After');
        const delay = retryAfter ? parseInt(retryAfter, 10) * 1000 : RETRY_BASE_DELAY * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      const errorMessage = await readErrorMessage(response);
      throw Object.assign(new Error(`OpenCode Go API Error (${response.status}): ${errorMessage}`), { status: response.status });
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      if ((error.name === 'TypeError' || error.name === 'AbortError') && attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, RETRY_BASE_DELAY * Math.pow(2, attempt)));
        continue;
      }

      if (error.name === 'AbortError') {
        throw new Error(`OpenCode Go API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }

      throw error;
    }
  }

  throw lastError;
}

function extractMessagesContent(data) {
  if (typeof data?.content === 'string') return data.content;
  if (!Array.isArray(data?.content)) return '';

  return data.content
    .map(part => {
      if (typeof part === 'string') return part;
      if (typeof part?.text === 'string') return part.text;
      return '';
    })
    .join('');
}

async function callChatCompletions(apiKey, model, prompt, onUsage = null, requestFetch) {
  const response = await fetchWithRetry(OPENCODE_GO_CHAT_COMPLETIONS_URL, {
    requestFetch,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      max_tokens: estimateMaxTokens(prompt.length)
    })
  });

  const data = await response.json();

  if (onUsage && data.usage) {
    onUsage({
      inputTokens: data.usage.prompt_tokens || data.usage.input_tokens || 0,
      outputTokens: data.usage.completion_tokens || data.usage.output_tokens || 0
    });
  }

  const content = completeChoice(data);
  if (!content) throw new Error('OpenCode Go APIから応答がありませんでした');
  return content;
}

async function callMessages(apiKey, model, prompt, onUsage = null, requestFetch) {
  const response = await fetchWithRetry(OPENCODE_GO_MESSAGES_URL, {
    requestFetch,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      max_tokens: estimateMaxTokens(prompt.length)
    })
  });

  const data = await response.json();

  if (onUsage && data.usage) {
    onUsage({
      inputTokens: data.usage.input_tokens || data.usage.prompt_tokens || 0,
      outputTokens: data.usage.output_tokens || data.usage.completion_tokens || 0
    });
  }

  if (data.stop_reason && !['end_turn', 'stop_sequence'].includes(data.stop_reason)) {
    throw new Error(`Incomplete response (${data.stop_reason})`);
  }
  const content = extractMessagesContent(data);
  if (!content) throw new Error('OpenCode Go APIから応答がありませんでした');
  return content;
}

async function callOpenCodeGo(apiKey, model, prompt, onUsage = null, requestFetch) {
  if (usesMessagesEndpoint(model)) {
    return callMessages(apiKey, model, prompt, onUsage, requestFetch);
  }
  return callChatCompletions(apiKey, model, prompt, onUsage, requestFetch);
}

export async function translateText(text, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  if (!text || !text.trim()) return text;
  const prompt = buildTranslationPrompt(text, targetLang, options);
  const result = await callOpenCodeGo(apiKey, model, prompt, onUsage, options.requestFetch);
  return stripLeadingRoleParen(result.trim());
}

export async function translateBatch(texts, targetLang, apiKey, model = DEFAULT_MODEL, onUsage = null, options = {}) {
  return translateNumbered(texts, targetLang, options,
    prompt => callOpenCodeGo(apiKey, model, prompt, onUsage, options.requestFetch),
    (text, opts) => translateText(text, targetLang, apiKey, model, onUsage, opts));
}

export async function listModels() {
  const response = await fetchWithRetry(OPENCODE_GO_MODELS_URL, { method: 'GET' }, 1);
  const data = await response.json();
  return (data.data || []).map(m => m.id).filter(Boolean);
}

export async function testApiKey(apiKey, model) {
  try {
    const result = await translateText('Hello', '日本語', apiKey, model || DEFAULT_MODEL);
    return !!result;
  } catch (e) {
    throw e;
  }
}
