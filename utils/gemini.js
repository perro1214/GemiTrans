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
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });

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
      throw new Error(`Gemini API Error (${response.status}): ${errorMessage}`);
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
      maxOutputTokens: 8192
    }
  };

  const response = await fetchWithRetry(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestBody)
  });

  const data = await response.json();

  if (!data.candidates || data.candidates.length === 0) {
    throw new Error('Gemini APIから応答がありませんでした');
  }

  const translatedText = data.candidates[0]?.content?.parts?.[0]?.text;

  if (!translatedText) {
    throw new Error('翻訳結果の取得に失敗しました');
  }

  if (onUsage && data.usageMetadata) {
    onUsage({
      inputTokens: data.usageMetadata.promptTokenCount || 0,
      outputTokens: data.usageMetadata.candidatesTokenCount || 0
    });
  }

  return unmaskEmojis(stripLeadingRoleParen(translatedText.trim()), map);
}

/**
 * ページ文脈（タイトル・ドメイン・html lang）をプロンプトのヘッダー行に整形する。
 * 何も無いときは空文字列を返す。
 */
function buildContextBlock(pageContext) {
  if (!pageContext) return '';
  const title = (pageContext.title || '').trim();
  const hostname = (pageContext.hostname || '').trim();
  const pageLang = (pageContext.pageLang || '').trim();
  const lines = [];
  if (title) lines.push(`- Page title: ${title}`);
  if (hostname) lines.push(`- Domain: ${hostname}`);
  if (pageLang) lines.push(`- Source html lang attribute: ${pageLang}`);
  if (lines.length === 0) return '';
  return `\nPage context (metadata only — use to decide tone and terminology, never translate or quote this block):\n${lines.join('\n')}\n`;
}

/**
 * モデルが出力に "(h1) 翻訳" のように role ヒントを残してしまった場合に備えた後処理。
 * 単純な `(識別子)` だけを先頭から剥がし、本文の括弧は壊さない。
 */
function stripLeadingRoleParen(s) {
  if (!s) return s;
  return s.replace(/^\s*\(([\w-]{1,24})\)\s+/, '');
}

/**
 * 翻訳用のプロンプトを構築する
 * @param {string} text - 翻訳するテキスト
 * @param {string} targetLang - 翻訳先の言語
 * @param {{role?: string, pageContext?: object|null}} [options]
 * @returns {string} プロンプト文字列
 */
function buildTranslationPrompt(text, targetLang, options = {}) {
  const contextBlock = buildContextBlock(options.pageContext);
  const role = options.role ? String(options.role) : '';
  const roleBlock = role
    ? `\nRole hint for this fragment: ${role}. Use it only to pick tone/length (e.g. headings stay headline-like, buttons/labels stay short and actionable). Never mention the role hint in your output.\n`
    : '';

  return `You are a professional translator localizing a live web page into ${targetLang}.
Translate the fragment below so it reads naturally to a native ${targetLang} speaker while faithfully preserving the author's intent, voice, and register.
${contextBlock}${roleBlock}
Preserve:
- Voice and register (formal/casual, polite/plain, marketing/technical/conversational).
- Emphasis cues (ALL CAPS, !, ?, "…", em-dashes, quotation styles).
- Emoji, symbols, bullets, and surrounding punctuation — exactly.
- Proper nouns, brand/product/people names, code identifiers, URLs, file paths, version numbers, hashtags, @mentions — do not translate or transliterate unless an established local form exists.
- Numbers, units, dates, currency — keep values; adapt format only when standard in ${targetLang}.

Style:
- Render idioms and metaphors with the closest natural equivalent, not literally.
- For headings stay headline-like; for buttons/labels keep it short and actionable.
- If the text is already in ${targetLang}, or is purely symbolic/numeric/untranslatable, return it unchanged.
- If the text consists solely of emoji, icons, or symbols (e.g. ☰ • › ← ▸ ✓ ★) with no translatable words, return it exactly as-is.

Output rules:
- Output ONLY the translation. No quotes, no code fences, no explanations, no role hint, no notes.

Text:
${text}`;
}

/**
 * バッチ翻訳用プロンプトを構築する（番号付きフォーマット + role ヒント）
 * 番号付きの方が Gemini が構造を崩しにくく、役割を (paren) で添えることで
 * "ヘッドライン調 / ボタン調 / 本文" のトーンをモデルに意識させる。
 */
function buildBatchPrompt(texts, targetLang, options = {}) {
  const contextBlock = buildContextBlock(options.pageContext);
  const roles = Array.isArray(options.roles) ? options.roles : [];
  const numbered = texts
    .map((t, i) => {
      const r = roles[i] ? String(roles[i]) : 'body';
      return `[${i + 1}] (${r}) ${t}`;
    })
    .join('\n');

  return `You are a professional translator localizing a live web page into ${targetLang}.
The numbered items below are independent text fragments from the SAME page (headings, body text, buttons, menus, captions, etc.). Use the surrounding items as context to pick the right tone and terminology, but translate each item on its own line.
${contextBlock}
Each item is prefixed with a role hint in parentheses (e.g. "(h1)", "(button)", "(body)", "(link)", "(caption)"). Use the hint to decide tone and length — headings stay headline-like, buttons/labels stay short and actionable, body stays natural prose — but DO NOT echo the role hint in your output.

Items sharing the same "@group-N" suffix (e.g. "(option@group-1)") belong to the same UI component (dropdown, menu, tab bar, etc.). Translate them as a coherent set — use sibling items to disambiguate abbreviations and pick consistent terminology. For example if you see "Auto Sort", "Price (inc.)", "Price (dec.)" in the same group, recognize "inc./dec." as increasing/decreasing (ascending/descending), not "including" or "December".

Preserve for every item:
- Voice and register (formal/casual, polite/plain, marketing/technical/conversational), kept CONSISTENT across items from the same page.
- Emphasis cues (ALL CAPS, !, ?, "…", em-dashes), emoji, symbols, bullets, and punctuation style.
- Proper nouns, brand/product/people names, code identifiers, URLs, file paths, version numbers, hashtags, @mentions — keep as-is unless an established local form exists.
- Numbers, units, dates, currency — keep values; adapt format only when standard in ${targetLang}.
- Approximate length: short labels stay short; headings stay headline-like; body stays natural prose.

Other rules:
- Prefer the closest natural equivalent over literal word-by-word translation.
- If an item is already in ${targetLang}, or is purely symbolic/numeric, return it unchanged.
- If an item consists solely of emoji, icons, or symbols (e.g. ☰ • › ← ▸ ✓ ★) with no translatable words, return it exactly as-is.
- Translate every item — never refuse, never ask for context, never merge or split items.

Output format (strict):
- Exactly one line per item in the same numbered format: "[N] <translation>".
- Do NOT repeat the "(role)" hint.
- No blank lines, no headers, no commentary, no code fences.

Items:
${numbered}`;
}

/**
 * 番号付きフォーマットのレスポンスをパースする
 * 複数行にまたがる翻訳も正しく収集する
 * @param {string} responseText
 * @param {number} expectedCount
 * @returns {Array<string|null>} パース結果（取得できなかった項目はnull）
 */
function parseBatchResponse(responseText, expectedCount) {
  const results = new Array(expectedCount).fill(null);
  let currentIdx = -1;
  let currentLines = [];

  function flush() {
    if (currentIdx >= 0 && currentIdx < expectedCount) {
      const value = stripLeadingRoleParen(currentLines.join('\n').trim());
      results[currentIdx] = value || null;
    }
  }

  for (const line of responseText.split('\n')) {
    const match = line.match(/^\[(\d+)\]\s*(.*)/);
    if (match) {
      flush();
      currentIdx = parseInt(match[1], 10) - 1;
      currentLines = [match[2]];
    } else if (currentIdx >= 0) {
      currentLines.push(line);
    }
  }
  flush();

  return results;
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

  // 1件のみの場合は通常翻訳
  if (texts.length === 1) {
    try {
      return [await translateText(texts[0], targetLang, apiKey, model, onUsage, {
        role: roles[0],
        pageContext
      })];
    } catch (e) {
      // エラー時は null を返し、呼び出し側で処理させる
      return [null];
    }
  }

  const url = `${GEMINI_API_BASE}/${model}:generateContent?key=${apiKey}`;

  // 各テキストの絵文字をマスクしてからバッチプロンプトを構築
  const emojiMasks = texts.map(t => maskEmojis(t));
  const maskedTexts = emojiMasks.map(m => m.masked);

  try {
    // 番号付きフォーマットでバッチリクエスト
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildBatchPrompt(maskedTexts, targetLang, { roles, pageContext }) }] }],
        generationConfig: { temperature: 0.1, topP: 0.95, maxOutputTokens: 8192 }
      })
    });

    const data = await response.json();

    if (onUsage && data.usageMetadata) {
      onUsage({
        inputTokens: data.usageMetadata.promptTokenCount || 0,
        outputTokens: data.usageMetadata.candidatesTokenCount || 0
      });
    }

    const responseText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = parseBatchResponse(responseText, texts.length).map(
      (r, i) => r !== null ? unmaskEmojis(r, emojiMasks[i].map) : null
    );

    // パースできなかった項目だけ並列で個別翻訳（直列フォールバックを廃止）
    const missIndices = parsed.reduce((acc, r, i) => {
      if (r === null) acc.push(i);
      return acc;
    }, []);

    if (missIndices.length === 0) return parsed;

    const missResults = await Promise.all(
      missIndices.map(async i => {
        try {
          return await translateText(texts[i], targetLang, apiKey, model, onUsage, {
            role: roles[i], pageContext
          });
        } catch (e) { return null; }
      })
    );
    missIndices.forEach((origIdx, j) => { parsed[origIdx] = missResults[j]; });
    return parsed;

  } catch (e) {
    // バッチリクエスト自体が失敗した場合も並列で個別翻訳
    return Promise.all(texts.map(async (text, i) => {
      try {
        return await translateText(text, targetLang, apiKey, model, onUsage, {
          role: roles[i], pageContext
        });
      } catch (e) { return null; }
    }));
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
