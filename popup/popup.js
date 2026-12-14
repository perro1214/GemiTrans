function normalizeContextParallelism(value) {
    return Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 6 ? Number(value) : 3;
}
/**
 * Popup Script
 * ポップアップUIのロジック
 */

// DOM要素の取得
const elements = {
    connections: document.getElementById('connection-settings'),
    setup: document.getElementById('setup-btn'),
    discard: document.getElementById('discard-settings'),
    settingsStatus: document.getElementById('settings-status'),
    adminStatus: document.getElementById('admin-status'),
    apiProvider: document.getElementById('api-provider'),
    // Gemini
    geminiKeyField: document.getElementById('gemini-key-field'),
    apiKey: document.getElementById('api-key'),
    toggleKey: document.getElementById('toggle-key'),
    keyStatus: document.getElementById('key-status'),
    geminiModelField: document.getElementById('gemini-model-field'),
    modelSelect: document.getElementById('model-select'),
    geminiRefresh: document.getElementById('gemini-refresh'),
    // OpenRouter
    openrouterKeyField: document.getElementById('openrouter-key-field'),
    openrouterApiKey: document.getElementById('openrouter-api-key'),
    toggleOpenrouterKey: document.getElementById('toggle-openrouter-key'),
    openrouterKeyStatus: document.getElementById('openrouter-key-status'),
    openrouterModelField: document.getElementById('openrouter-model-field'),
    openrouterModelSelect: document.getElementById('openrouter-model-select'),
    // SambaNova
    sambanovaKeyField: document.getElementById('sambanova-key-field'),
    sambanovaApiKey: document.getElementById('sambanova-api-key'),
    toggleSambanovaKey: document.getElementById('toggle-sambanova-key'),
    sambanovaKeyStatus: document.getElementById('sambanova-key-status'),
    sambanovaModelField: document.getElementById('sambanova-model-field'),
    sambanovaModelSelect: document.getElementById('sambanova-model-select'),
    sambanovaRefresh: document.getElementById('sambanova-refresh'),
    // NVIDIA
    nvidiaKeyField: document.getElementById('nvidia-key-field'),
    nvidiaApiKey: document.getElementById('nvidia-api-key'),
    toggleNvidiaKey: document.getElementById('toggle-nvidia-key'),
    nvidiaKeyStatus: document.getElementById('nvidia-key-status'),
    nvidiaModelField: document.getElementById('nvidia-model-field'),
    nvidiaModelSelect: document.getElementById('nvidia-model-select'),
    nvidiaRefresh: document.getElementById('nvidia-refresh'),
    // Cerebras
    cerebrasKeyField: document.getElementById('cerebras-key-field'),
    cerebrasApiKey: document.getElementById('cerebras-api-key'),
    toggleCerebrasKey: document.getElementById('toggle-cerebras-key'),
    cerebrasKeyStatus: document.getElementById('cerebras-key-status'),
    cerebrasModelField: document.getElementById('cerebras-model-field'),
    cerebrasModelSelect: document.getElementById('cerebras-model-select'),
    cerebrasRefresh: document.getElementById('cerebras-refresh'),
    // PlaMo
    plamoKeyField: document.getElementById('plamo-key-field'),
    plamoApiKey: document.getElementById('plamo-api-key'),
    togglePlamoKey: document.getElementById('toggle-plamo-key'),
    plamoKeyStatus: document.getElementById('plamo-key-status'),
    plamoModelField: document.getElementById('plamo-model-field'),
    plamoModelSelect: document.getElementById('plamo-model-select'),
    plamoRefresh: document.getElementById('plamo-refresh'),
    // OpenCode Go
    opencodeGoKeyField: document.getElementById('opencode-go-key-field'),
    opencodeGoApiKey: document.getElementById('opencode-go-api-key'),
    toggleOpencodeGoKey: document.getElementById('toggle-opencode-go-key'),
    opencodeGoKeyStatus: document.getElementById('opencode-go-key-status'),
    opencodeGoModelField: document.getElementById('opencode-go-model-field'),
    opencodeGoModelSelect: document.getElementById('opencode-go-model-select'),
    opencodeGoRefresh: document.getElementById('opencode-go-refresh'),
    // ロリポップ！AI Gateway
    lolipopKeyField: document.getElementById('lolipop-key-field'),
    lolipopApiKey: document.getElementById('lolipop-api-key'),
    toggleLolipopKey: document.getElementById('toggle-lolipop-key'),
    lolipopKeyStatus: document.getElementById('lolipop-key-status'),
    lolipopModelField: document.getElementById('lolipop-model-field'),
    lolipopModelSelect: document.getElementById('lolipop-model-select'),
    lolipopRefresh: document.getElementById('lolipop-refresh'),
    // ローカルAPI
    lmstudioEndpointField: document.getElementById('lmstudio-endpoint-field'),
    lmstudioEndpoint: document.getElementById('lmstudio-endpoint'),
    lmstudioKeyStatus: document.getElementById('lmstudio-key-status'),
    lmstudioModelField: document.getElementById('lmstudio-model-field'),
    lmstudioModelSelect: document.getElementById('lmstudio-model-select'),
    lmstudioRefresh: document.getElementById('lmstudio-refresh'),
    lmstudioSourceLangField: document.getElementById('lmstudio-source-lang-field'),
    lmstudioSourceLang: document.getElementById('lmstudio-source-lang'),
    // 共通
    targetLang: document.getElementById('target-lang'),
    batchSize: document.getElementById('batch-size'),
    googlePreviewEnabled: document.getElementById('google-preview-enabled'),
    googleTranslateApiKey: document.getElementById('google-translate-api-key'),
    contextAwareParallel: document.getElementById('context-aware-parallel'),
    contextParallelism: document.getElementById('context-parallelism'),
    saveSettings: document.getElementById('save-settings'),
    translationUnderline: document.getElementById('translation-underline'),
    originalTooltip: document.getElementById('original-tooltip'),
    autoTranslate: document.getElementById('auto-translate'),
    verboseLog: document.getElementById('verbose-log'),
    translateBtn: document.getElementById('translate-btn'),
    cancelBtn: document.getElementById('cancel-btn'),
    restoreBtn: document.getElementById('restore-btn'),
    progressContainer: document.getElementById('progress-container'),
    progressText: document.getElementById('progress-text'),
    progressPercent: document.getElementById('progress-percent'),
    progressFill: document.getElementById('progress-fill'),
    statusMessage: document.getElementById('status-message'),
    logList: document.getElementById('log-list'),
    clearLogs: document.getElementById('clear-logs'),
    usageContent: document.getElementById('usage-content'),
    clearUsage: document.getElementById('clear-usage'),
    clearCache: document.getElementById('clear-cache'),
    cacheSitesPanel: document.getElementById('cache-sites-panel'),
    cacheSitesList: document.getElementById('cache-sites-list')
};

// ログフィルター状態
const logFilter = {
    levels: new Set(['INFO', 'WARN', 'ERROR']),
    source: 'all'
};

// 取得済みログのキャッシュ（フィルター再適用用）
let allFetchedLogs = [];
const settingsStorage = chrome.storage.local;
const MESSAGE_TIMEOUT_MS = 30000;

function normalizeProvider(provider) {
    if (provider === 'groq') return 'gemini';
    return Object.hasOwn(providerFields, provider) ? provider : 'gemini';
}

function resolveBatchMaxChars(value) {
    return typeof value === 'number' ? value : 3000;
}

async function cleanupRemovedProviderSettings() {
    const result = await settingsStorage.get([
        'apiProvider',
        'groqApiKey',
        'groqModel'
    ]);

    const updates = {};
    const removeKeys = [];
    const normalizedProvider = normalizeProvider(result.apiProvider);

    if (result.apiProvider === 'groq' && normalizedProvider !== result.apiProvider) {
        updates.apiProvider = normalizedProvider;
    }

    if (result.groqApiKey !== undefined) removeKeys.push('groqApiKey');
    if (result.groqModel !== undefined) removeKeys.push('groqModel');

    if (removeKeys.length > 0) {
        await settingsStorage.remove(removeKeys);
    }
    if (Object.keys(updates).length > 0) {
        await settingsStorage.set(updates);
    }
}

// 初期化
document.addEventListener('DOMContentLoaded', init);

let activeTabId = null;
let activeDocumentId = null;
async function bindTab(tabId) {
    activeTabId = tabId;
    activeDocumentId = null;
    try {
        const frame = await chrome.webNavigation.getFrame({ tabId, frameId: 0 });
        if (activeTabId === tabId) activeDocumentId = frame?.documentId;
    } catch { /* Browser pages may not expose a frame. */ }
}
let activeOperationId = null;
let savedRevision = null;
let providerDirty = false;
let translatingNow = false;
let canRestore = false;
let configured = false;
let restrictedPage = false;
let saving = false;
let savedTarget = '日本語';
let currentPanel = 'translate';
const byId = id => document.getElementById(id);
const providerFields = {
    gemini: ['apiKey', 'model'],
    openrouter: ['openrouterApiKey', 'openrouterModel'],
    sambanova: ['sambanovaApiKey', 'sambanovaModel'],
    nvidia: ['nvidiaApiKey', 'nvidiaModel'],
    cerebras: ['cerebrasApiKey', 'cerebrasModel'],
    plamo: ['plamoApiKey', 'plamoModel'],
    opencodego: ['opencodeGoApiKey', 'opencodeGoModel'],
    lolipop: ['lolipopApiKey', 'lolipopModel'],
    lmstudio: ['lmstudioEndpoint', 'lmstudioModel']
};

function switchPanel(id, focus = true) {
    currentPanel = id;
    for (const tab of document.querySelectorAll('[role="tab"]')) {
        const active = tab.id === 'tab-' + id;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        byId(tab.getAttribute('aria-controls')).hidden = !active;
        if (active && focus) tab.focus();
    }
    window.scrollTo(0, 0);
    if (id === 'usage') {
        loadUsage();
        if (elements.cacheSitesPanel.open) loadCacheSites();
        if (byId('log-section').open) loadLogs();
    }
}

function renderActions() {
    const needsSetup = !configured || providerDirty;
    const { translateBtn, restoreBtn, setup } = elements;
    setup.classList.toggle('hidden', translatingNow || !needsSetup);
    setup.textContent = providerDirty ? '未保存の設定を確認' : '翻訳サービスを設定';
    translateBtn.classList.toggle('hidden', translatingNow || needsSetup);
    translateBtn.classList.toggle('secondary', canRestore);
    translateBtn.classList.toggle('primary', !canRestore);
    translateBtn.querySelector('.btn-text').textContent = canRestore ? '再翻訳' : 'このページを翻訳';
    translateBtn.disabled = translatingNow || providerDirty || restrictedPage;
    restoreBtn.classList.toggle('hidden', translatingNow || !canRestore);
    elements.targetLang.disabled = translatingNow;
    elements.discard.classList.toggle('hidden', !providerDirty);
    elements.saveSettings.disabled = saving || translatingNow;
    if (!saving) elements.saveSettings.querySelector('.btn-text').textContent = translatingNow
        ? '翻訳終了後に保存できます' : '保存して接続確認';
    byId('actions').classList.toggle('hidden', translatingNow);
}

function showConnection(settings) {
    const provider = normalizeProvider(settings.apiProvider);
    const [key, model] = providerFields[provider];
    const name = [...elements.apiProvider.options].find(option => option.value === provider)?.textContent || provider;
    configured = provider === 'lmstudio' || !!settings[key] && (provider !== 'lolipop' || !!settings[model]);
    const modelId = settings[model] || '標準モデル';
    byId('service-label').textContent = configured ? name : '翻訳サービスが未設定です';
    byId('model-label').textContent = configured ? modelId : 'APIキーまたはローカルの接続先が必要です。';
    byId('model-label').title = configured ? modelId : '';
    byId('edit-service').classList.toggle('unconfigured', !configured);
    byId('preview-note').classList.toggle('hidden', !settings.googlePreviewEnabled);
    const source = byId('source-label');
    source.textContent = '自動判定';
    if (provider === 'lmstudio' && !/plamo-3-translate/i.test(modelId)) {
        const lang = settings.lmstudioSourceLang || 'en';
        try { source.textContent = new Intl.DisplayNames('ja', { type: 'language' }).of(lang); }
        catch { source.textContent = lang; }
    }
    source.title = source.textContent;
    renderActions();
}

function updateOptions() {
    byId('preview-fields').classList.toggle('hidden', !elements.googlePreviewEnabled.checked);
    byId('key-notice').classList.toggle('hidden', elements.apiProvider.value === 'lmstudio' && !elements.googlePreviewEnabled.checked);
    byId('parallel-options').classList.toggle('hidden', !elements.contextAwareParallel.checked);
    elements.contextParallelism.disabled = !elements.contextAwareParallel.checked;
}

function markDirty() {
    providerDirty = true;
    renderActions();
    showMessage(elements.settingsStatus, '未保存の変更があります。', 'info');
}

function setUpNavigation() {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => switchPanel(tab.id.slice(4)));
        tab.addEventListener('keydown', event => {
            const target = { ArrowLeft: (i + tabs.length - 1) % tabs.length,
                ArrowRight: (i + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
            if (target === undefined) return;
            event.preventDefault();
            switchPanel(tabs[target].id.slice(4));
        });
    });
    for (const button of [elements.setup, byId('edit-service')]) {
        button.addEventListener('click', () => {
            switchPanel('settings', false);
            elements.apiProvider.focus();
        });
    }
    elements.connections.addEventListener('input', markDirty);
    elements.connections.addEventListener('change', markDirty);
    elements.googlePreviewEnabled.addEventListener('change', updateOptions);
    elements.discard.addEventListener('click', async () => {
        providerDirty = false;
        elements.settingsStatus.classList.add('hidden');
        document.querySelectorAll('.key-status').forEach(el => el.classList.add('hidden'));
        await loadSettings();
        showMessage(elements.settingsStatus, '保存済みの設定に戻しました。', 'success');
    });
    elements.targetLang.addEventListener('change', async () => {
        const targetLang = elements.targetLang.value;
        elements.targetLang.disabled = true;
        try {
            await settingsStorage.set({ targetLang });
            savedTarget = targetLang;
            if (canRestore) showStatus('「再翻訳」で選んだ言語に変更できます。', 'info');
        } catch {
            elements.targetLang.value = savedTarget;
            showStatus('翻訳先を保存できませんでした。', 'error');
        } finally { elements.targetLang.disabled = translatingNow; }
    });
}
const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

async function init() {
    setupEventListeners();
    chrome.commands?.getAll().then(commands => {
        const shortcut = commands.find(c => c.name === 'translate-page')?.shortcut;
        if (shortcut) {
            byId('shortcut').textContent = shortcut;
            byId('shortcut').hidden = false;
        }
    }).catch(() => {});
    await Promise.all([loadSettings(), checkTranslationState()]);
}

function selectSavedModel(select, id) {
    if (!id) return;
    if (![...select.options].some(option => option.value === id)) {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = `${id}（保存済み）`;
        select.appendChild(option);
    }
    select.value = id;
}

async function permitEndpoint(value, request = false) {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.hash || url.search || url.hostname.includes('*')) throw new Error('有効なHTTP(S)接続先を指定してください');
    const origins = [`${url.protocol}//${url.hostname}/*`];
    const granted = request ? await chrome.permissions.request({ origins }) : await chrome.permissions.contains({ origins });
    if (!granted) throw new Error('モデル一覧の更新または設定の保存時に接続先を許可してください');
}

function fetchModels(url, options = {}) {
    return fetch(url, { ...options, signal: options.signal || globalThis.AbortSignal?.timeout?.(10000) });
}

/**
 * 保存済み設定を読み込む
 */
async function loadSettings() {
    try {
        await cleanupRemovedProviderSettings();
        const result = await settingsStorage.get([
            'apiKey', 'openrouterApiKey', 'apiProvider', 'translationRevision',
            'targetLang', 'model', 'openrouterModel', 'sambanovaApiKey', 'sambanovaModel',
            'nvidiaApiKey', 'nvidiaModel', 'cerebrasApiKey', 'cerebrasModel', 'plamoApiKey', 'plamoModel',
            'opencodeGoApiKey', 'opencodeGoModel',
            'lolipopApiKey', 'lolipopModel',
            'lmstudioEndpoint', 'lmstudioModel', 'lmstudioSourceLang',
            'translationUnderline', 'originalTooltip', 'autoTranslate', 'batchMaxChars', 'verboseLog', 'contextAwareParallel', 'contextParallelism',
            'googlePreviewEnabled', 'googleTranslateApiKey'
        ]);

        // プロバイダー設定
        savedRevision = result.translationRevision ?? null;
        const provider = normalizeProvider(result.apiProvider);
        elements.apiProvider.value = provider;
        updateProviderUI(provider);

        for (const [key, model] of Object.values(providerFields)) {
            elements[key].value = result[key] || (key === 'lmstudioEndpoint' ? 'http://localhost:1234' : '');
            if (model !== 'lolipopModel') selectSavedModel(elements[model + 'Select'], result[model]);
        }
        if (!result.lolipopModel) resetLolipopModels();
        if (result.lolipopModel) {
            const option = document.createElement('option');
            option.value = result.lolipopModel;
            option.textContent = result.lolipopModel;
            elements.lolipopModelSelect.replaceChildren(option);
            elements.lolipopModelSelect.value = result.lolipopModel;
        }

        elements.lmstudioSourceLang.value = result.lmstudioSourceLang || 'en';
        savedTarget = result.targetLang || '日本語';
        elements.targetLang.value = savedTarget;

        if (result.batchMaxChars !== undefined) {
            elements.batchSize.value = String(result.batchMaxChars);
        }

        elements.googlePreviewEnabled.checked = !!result.googlePreviewEnabled;
        elements.googleTranslateApiKey.value = result.googleTranslateApiKey || '';
        elements.contextParallelism.value = String(normalizeContextParallelism(result.contextParallelism));
        elements.contextAwareParallel.checked = !!result.contextAwareParallel;
        elements.contextParallelism.disabled = !elements.contextAwareParallel.checked;
        elements.translationUnderline.checked = result.translationUnderline !== false;
        elements.originalTooltip.checked = result.originalTooltip !== false;
        elements.autoTranslate.checked = !!result.autoTranslate;
        elements.verboseLog.checked = !!result.verboseLog;
        updateOptions();
        showConnection(result);

        if (provider === 'gemini' && result.apiKey) {
            await loadGeminiModels(result.apiKey, result.model);
        } else if (result.model && [...elements.modelSelect.options].some(o => o.value === result.model)) {
            elements.modelSelect.value = result.model;
        }

        if (provider === 'openrouter') {
            await loadOpenRouterModels(result.openrouterModel);
        } else if (result.openrouterModel && [...elements.openrouterModelSelect.options].some(o => o.value === result.openrouterModel)) {
            elements.openrouterModelSelect.value = result.openrouterModel;
        }

        if (provider === 'sambanova') {
            await loadSambaNovaModels(result.sambanovaModel);
        } else if (result.sambanovaModel && [...elements.sambanovaModelSelect.options].some(o => o.value === result.sambanovaModel)) {
            elements.sambanovaModelSelect.value = result.sambanovaModel;
        }

        if (provider === 'nvidia') {
            await loadNvidiaModels(result.nvidiaModel);
        } else if (result.nvidiaModel && [...elements.nvidiaModelSelect.options].some(o => o.value === result.nvidiaModel)) {
            elements.nvidiaModelSelect.value = result.nvidiaModel;
        }
        if (provider === 'cerebras') {
            await loadCerebrasModels(result.cerebrasModel);
        } else if (result.cerebrasModel && [...elements.cerebrasModelSelect.options].some(o => o.value === result.cerebrasModel)) {
            elements.cerebrasModelSelect.value = result.cerebrasModel;
        }

        if (provider === 'plamo') {
            await loadPlaMoModels(result.plamoModel);
        } else if (result.plamoModel && [...elements.plamoModelSelect.options].some(o => o.value === result.plamoModel)) {
            elements.plamoModelSelect.value = result.plamoModel;
        }

        if (provider === 'opencodego') {
            await loadOpenCodeGoModels(result.opencodeGoModel);
        } else if (result.opencodeGoModel && [...elements.opencodeGoModelSelect.options].some(o => o.value === result.opencodeGoModel)) {
            elements.opencodeGoModelSelect.value = result.opencodeGoModel;
        }

        if (provider === 'lmstudio') {
            await loadLMStudioModels(result.lmstudioModel);
            // オンデマンドルーター利用時、ポップアップを開いた時点で裏でモデルを事前ロードしておく
            if (/(?:^|[/_-])plamo-3-translate(?:$|[.:/_-])/i.test(elements.lmstudioModelSelect.value || result.lmstudioModel || '')) {
                chrome.runtime.sendMessage({ type: 'PREWARM_LOCAL_MODEL' }).catch(() => {});
            }
        }
        if (provider === 'lolipop') {
            await loadLolipopModels(result.lolipopApiKey, result.lolipopModel);
        }

    } catch (error) {
        showStatus('保存した設定を読み込めませんでした。ポップアップを開き直してください。', 'error');
    }
}

/**
 * プロバイダーに応じてUIの表示/非表示を切り替える
 */
function updateProviderUI(provider) {
    const isOpenRouter = provider === 'openrouter';
    const isSambaNova = provider === 'sambanova';
    const isNvidia = provider === 'nvidia';
    const isCerebras = provider === 'cerebras';
    const isPlaMo = provider === 'plamo';
    const isOpenCodeGo = provider === 'opencodego';
    const isLolipop = provider === 'lolipop';
    const isLMStudio = provider === 'lmstudio';
    const isGemini = provider === 'gemini';

    elements.geminiKeyField.classList.toggle('hidden', !isGemini);
    elements.geminiModelField.classList.toggle('hidden', !isGemini);
    elements.openrouterKeyField.classList.toggle('hidden', !isOpenRouter);
    elements.openrouterModelField.classList.toggle('hidden', !isOpenRouter);
    elements.sambanovaKeyField.classList.toggle('hidden', !isSambaNova);
    elements.sambanovaModelField.classList.toggle('hidden', !isSambaNova);
    elements.nvidiaKeyField.classList.toggle('hidden', !isNvidia);
    elements.nvidiaModelField.classList.toggle('hidden', !isNvidia);
    elements.cerebrasKeyField.classList.toggle('hidden', !isCerebras);
    elements.cerebrasModelField.classList.toggle('hidden', !isCerebras);
    elements.plamoKeyField.classList.toggle('hidden', !isPlaMo);
    elements.plamoModelField.classList.toggle('hidden', !isPlaMo);
    elements.opencodeGoKeyField.classList.toggle('hidden', !isOpenCodeGo);
    elements.opencodeGoModelField.classList.toggle('hidden', !isOpenCodeGo);
    elements.lolipopKeyField.classList.toggle('hidden', !isLolipop);
    elements.lolipopModelField.classList.toggle('hidden', !isLolipop);
    elements.lmstudioEndpointField.classList.toggle('hidden', !isLMStudio);
    elements.lmstudioModelField.classList.toggle('hidden', !isLMStudio);
    elements.lmstudioSourceLangField.classList.toggle('hidden', !isLMStudio);
}

const GEMINI_FALLBACK_MODELS = [
    { id: 'gemini-2.0-flash',              name: 'Gemini 2.0 Flash（高速）' },
    { id: 'gemini-2.0-flash-lite',         name: 'Gemini 2.0 Flash Lite（最速）' },
    { id: 'gemini-2.5-flash-preview-04-17',name: 'Gemini 2.5 Flash Preview' },
    { id: 'gemini-2.5-pro-preview-05-06',  name: 'Gemini 2.5 Pro（高精度）' },
];

/**
 * Gemini API からモデル一覧を取得してドロップダウンを構築する
 */
async function loadGeminiModels(apiKey, savedModel) {
    const select = elements.modelSelect;
    if (!apiKey) {
        showKeyStatus('APIキーを入力してください', 'error');
        return;
    }

    const btn = elements.geminiRefresh;
    const btnText = btn?.querySelector('.btn-text');
    if (btn) { btn.disabled = true; if (btnText) btnText.textContent = '取得中…'; }

    try {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 10000);
        const res = await fetchModels(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=100`,
            { signal: controller.signal }
        );
        clearTimeout(tid);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        const NON_TEXT_RE = /embedding|imagen|veo|aqa|tts|speech|vision-only/i;
        const models = (data.models || [])
            .filter(m => Array.isArray(m.supportedGenerationMethods) &&
                         m.supportedGenerationMethods.includes('generateContent') &&
                         !NON_TEXT_RE.test(m.name))
            .map(m => ({
                id: m.name.replace(/^models\//, ''),
                name: m.displayName || m.name.replace(/^models\//, '')
            }))
            .sort((a, b) => a.id.localeCompare(b.id));

        if (models.length === 0) throw new Error('利用可能なモデルが見つかりません');

        select.innerHTML = '';
        models.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.name;
            select.appendChild(opt);
        });

        const target = savedModel || 'gemini-2.0-flash';
        if ([...select.options].some(o => o.value === target)) {
            select.value = target;
        }

        showKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
    } catch (err) {
        // フォールバック: ハードコードリストを使用
        const currentVal = select.value;
        if (select.options.length === 0) {
            select.innerHTML = '';
            GEMINI_FALLBACK_MODELS.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = m.name;
                select.appendChild(opt);
            });
            const target = savedModel || 'gemini-2.0-flash';
            if ([...select.options].some(o => o.value === target)) select.value = target;
        } else if (currentVal) {
            select.value = currentVal;
        }
        showKeyStatus(`モデル一覧の取得に失敗: ${err.message}`, 'error');
    } finally {
        selectSavedModel(select, savedModel);
        if (btn) { btn.disabled = false; if (btnText) btnText.textContent = 'モデル一覧を更新'; }
    }
}

/**
 * ローカルAPI のモデル一覧を取得してドロップダウンを構築する
 */
const LMSTUDIO_FALLBACK_MODELS = [
    { id: 'plamo-3-translate-0.8b', name: 'PLaMo 3 Translate 0.8B (高速ローカル翻訳)' },
    { id: 'gemitrans-gemma4-e2b', name: 'Gemma 4 E2B QAT (GTX 1080 high-speed)' },
    { id: 'gemitrans-hymt2-1.8b', name: 'Hy-MT2 1.8B (GTX 1080 high-speed)' },
    { id: 'gemitrans-gemma4', name: 'Gemma 4 26B A4B (GTX 1080 optimized)' },
    { id: 'mlx-community/Hy-MT2-1.8B-4bit', name: 'Hy-MT2 1.8B 4bit (MLX)' },
    { id: 'mlx-community/Hy-MT2-7B-4bit', name: 'Hy-MT2 7B 4bit (MLX)' },
    { id: 'tencent/Hy-MT2-7B-GGUF:Q4_K_M', name: 'Hy-MT2 7B Q4_K_M (GGUF)' },
    { id: 'translategemma-4b-it', name: 'TranslateGemma 4B' }
];

async function loadLMStudioModels(savedModel) {
    const select = elements.lmstudioModelSelect;
    const endpoint = (elements.lmstudioEndpoint.value || 'http://localhost:1234').replace(/\/+$/, '');

    try {
        await permitEndpoint(endpoint);
        const response = await fetchModels(`${endpoint}/v1/models`);
        if (endpoint !== (elements.lmstudioEndpoint.value || 'http://localhost:1234').replace(/\/+$/, '')) return;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const models = (data.data || []).filter(m => (m.type === 'llm' || !m.type));

        select.innerHTML = '';
        if (models.length === 0) {
            LMSTUDIO_FALLBACK_MODELS.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = `${m.name} (未ロード)`;
                select.appendChild(opt);
            });
        } else {
            models.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                const state = m.state ? ` [${m.state}]` : '';
                opt.textContent = `${m.id}${state}`;
                select.appendChild(opt);
            });
        }

        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        } else {
            const preferred = [...select.options].find(o => /(?:^|[/_-])plamo-3-translate(?:$|[.:/_-])/i.test(o.value))
                || [...select.options].find(o => /gemitrans-gemma4-e2b/i.test(o.value))
                || [...select.options].find(o => /gemitrans-hymt2-1\.8b/i.test(o.value))
                || [...select.options].find(o => /gemitrans-gemma4/i.test(o.value))
                || [...select.options].find(o => /hy[-_]?mt2.*1\.8b.*4bit/i.test(o.value))
                || [...select.options].find(o => /hy[-_]?mt2.*7b.*4bit/i.test(o.value))
                || [...select.options].find(o => /hy[-_]?mt2/i.test(o.value))
                || [...select.options].find(o => /translategemma/i.test(o.value));
            if (preferred) select.value = preferred.value;
        }
        showLMStudioKeyStatus(`${models.length}件のモデルが見つかりました`, 'success');
    } catch (error) {
        select.innerHTML = '';
        LMSTUDIO_FALLBACK_MODELS.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.name;
            select.appendChild(opt);
        });
        if (savedModel) {
            if (![...select.options].some(o => o.value === savedModel)) {
                const opt = document.createElement('option');
                opt.value = savedModel;
                opt.textContent = savedModel;
                select.appendChild(opt);
            }
            select.value = savedModel;
        }
        showLMStudioKeyStatus(`ローカルAPIに接続できません: ${error.message}`, 'error');
    }
}

const SAMBANOVA_FALLBACK_MODELS = [
    { id: 'DeepSeek-V3.1', name: 'DeepSeek-V3.1（推奨）' },
    { id: 'Meta-Llama-3.3-70B-Instruct', name: 'Meta-Llama-3.3-70B-Instruct' },
    { id: 'Meta-Llama-3.1-8B-Instruct', name: 'Meta-Llama-3.1-8B-Instruct' },
    { id: 'MiniMax-M2.5', name: 'MiniMax-M2.5' },
    { id: 'gpt-oss-120b', name: 'gpt-oss-120b' },
    { id: 'Qwen3-32B', name: 'Qwen3-32B' },
    { id: 'Llama-4-Maverick-17B-128E-Instruct', name: 'Llama-4-Maverick-17B-128E-Instruct' }
];

const SAMBANOVA_MODEL_PREFERENCE = [
    'DeepSeek-V3.1',
    'DeepSeek-R1-0528',
    'Meta-Llama-3.3-70B-Instruct',
    'Meta-Llama-3.1-8B-Instruct',
    'MiniMax-M2.5',
    'gpt-oss-120b',
    'Qwen3-32B',
    'Llama-4-Maverick-17B-128E-Instruct'
];

const NVIDIA_FALLBACK_MODELS = [
    { id: 'meta/llama-3.1-70b-instruct', name: 'meta/llama-3.1-70b-instruct（推奨）' },
    { id: 'meta/llama-3.1-8b-instruct', name: 'meta/llama-3.1-8b-instruct' },
    { id: 'nvidia/llama-3.1-nemotron-70b-instruct', name: 'nvidia/llama-3.1-nemotron-70b-instruct' }
];

const NVIDIA_MODEL_PREFERENCE = [
    'meta/llama-3.1-70b-instruct',
    'meta/llama-3.1-8b-instruct',
    'nvidia/llama-3.1-nemotron-70b-instruct'
];

const CEREBRAS_FALLBACK_MODELS = [
    { id: 'llama-3.3-70b', name: 'llama-3.3-70b（推奨）' },
    { id: 'llama-3.1-8b', name: 'llama-3.1-8b' },
    { id: 'qwen-3-32b', name: 'qwen-3-32b' }
];

const PLAMO_FALLBACK_MODELS = [
    { id: 'plamo-2.0-prime', name: 'plamo-2.0-prime（推奨）' }
];

const OPENCODE_GO_MODEL_LABELS = {
    'qwen3.5-plus': 'Qwen3.5 Plus（推奨）',
    'qwen3.6-plus': 'Qwen3.6 Plus',
    'kimi-k2.6': 'Kimi K2.6',
    'kimi-k2.5': 'Kimi K2.5',
    'deepseek-v4-flash': 'DeepSeek V4 Flash',
    'deepseek-v4-pro': 'DeepSeek V4 Pro',
    'glm-5': 'GLM-5',
    'glm-5.1': 'GLM-5.1',
    'mimo-v2.5': 'MiMo-V2.5',
    'mimo-v2.5-pro': 'MiMo-V2.5-Pro',
    'mimo-v2-pro': 'MiMo-V2-Pro',
    'mimo-v2-omni': 'MiMo-V2-Omni',
    'hy3-preview': 'HY3 Preview',
    'minimax-m2.7': 'MiniMax M2.7',
    'minimax-m2.5': 'MiniMax M2.5'
};

const OPENCODE_GO_FALLBACK_MODELS = [
    { id: 'qwen3.5-plus', name: 'Qwen3.5 Plus（推奨）' },
    { id: 'qwen3.6-plus', name: 'Qwen3.6 Plus' },
    { id: 'kimi-k2.6', name: 'Kimi K2.6' },
    { id: 'kimi-k2.5', name: 'Kimi K2.5' },
    { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    { id: 'glm-5', name: 'GLM-5' },
    { id: 'glm-5.1', name: 'GLM-5.1' },
    { id: 'mimo-v2.5', name: 'MiMo-V2.5' },
    { id: 'mimo-v2.5-pro', name: 'MiMo-V2.5-Pro' },
    { id: 'minimax-m2.7', name: 'MiniMax M2.7' },
    { id: 'minimax-m2.5', name: 'MiniMax M2.5' }
];

const OPENCODE_GO_MODEL_PREFERENCE = [
    'qwen3.5-plus',
    'qwen3.6-plus',
    'kimi-k2.6',
    'kimi-k2.5',
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'glm-5',
    'glm-5.1',
    'mimo-v2.5',
    'mimo-v2.5-pro',
    'minimax-m2.7',
    'minimax-m2.5'
];

function isNvidiaChatModel(modelId) {
    const id = String(modelId || '').toLowerCase();
    if (!id) return false;
    if (id.includes('embed')) return false;
    if (id.includes('rerank')) return false;
    if (id.includes('vision')) return false;
    if (id.includes('tts')) return false;
    if (id.includes('asr')) return false;
    return true;
}

function isCerebrasChatModel(modelId) {
    const id = String(modelId || '').toLowerCase();
    if (!id) return false;
    if (id.includes('embed')) return false;
    if (id.includes('whisper')) return false;
    if (id.includes('tts')) return false;
    if (id.includes('asr')) return false;
    return true;
}

function isPlaMoChatModel(modelId) {
    const id = String(modelId || '').toLowerCase();
    return id.startsWith('plamo-');
}

function sortOpenCodeGoModels(models) {
    const order = new Map(OPENCODE_GO_MODEL_PREFERENCE.map((id, index) => [id, index]));
    return [...models].sort((a, b) => {
        const ai = order.has(a.id) ? order.get(a.id) : Number.MAX_SAFE_INTEGER;
        const bi = order.has(b.id) ? order.get(b.id) : Number.MAX_SAFE_INTEGER;
        if (ai !== bi) return ai - bi;
        return a.id.localeCompare(b.id);
    });
}

function sortNvidiaModels(models) {
    const order = new Map(NVIDIA_MODEL_PREFERENCE.map((id, index) => [id, index]));
    return [...models].sort((a, b) => {
        const ai = order.has(a.id) ? order.get(a.id) : Number.MAX_SAFE_INTEGER;
        const bi = order.has(b.id) ? order.get(b.id) : Number.MAX_SAFE_INTEGER;
        if (ai !== bi) return ai - bi;
        return a.id.localeCompare(b.id);
    });
}

function isSambaNovaChatModel(modelId) {
    const id = String(modelId || '').toLowerCase();
    if (!id) return false;
    if (id.includes('whisper')) return false;
    if (id.includes('e5-mistral')) return false;
    if (id.includes('embedding')) return false;
    return true;
}

function sortSambaNovaModels(models) {
    const order = new Map(SAMBANOVA_MODEL_PREFERENCE.map((id, index) => [id, index]));
    return [...models].sort((a, b) => {
        const ai = order.has(a.id) ? order.get(a.id) : Number.MAX_SAFE_INTEGER;
        const bi = order.has(b.id) ? order.get(b.id) : Number.MAX_SAFE_INTEGER;
        if (ai !== bi) return ai - bi;
        return a.id.localeCompare(b.id);
    });
}

async function loadSambaNovaModels(savedModel) {
    const select = elements.sambanovaModelSelect;
    select.innerHTML = '<option disabled selected>読み込み中...</option>';

    const apiKey = elements.sambanovaApiKey.value.trim();

    const applyModels = (models) => {
        select.innerHTML = '';
        models.forEach(model => {
            const opt = document.createElement('option');
            opt.value = model.id;
            opt.textContent = model.name || model.id;
            select.appendChild(opt);
        });

        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        } else if (select.options.length > 0) {
            select.selectedIndex = 0;
        }
    };

    if (!apiKey) {
        applyModels(SAMBANOVA_FALLBACK_MODELS);
        return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
        const response = await fetchModels('https://api.sambanova.ai/v1/models', {
            headers: { 'Authorization': `Bearer ${apiKey}` },
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData?.error?.message || errData?.message || `HTTP ${response.status}`);
        }

        const data = await response.json();
        const models = sortSambaNovaModels((data.data || [])
            .filter(m => m.id && isSambaNovaChatModel(m.id))
            .map(m => ({ id: m.id, name: m.id }))
        );

        if (models.length === 0) {
            throw new Error('利用可能なチャットモデルがありません');
        }

        applyModels(models);
        showSambanovaKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
    } catch (error) {
        clearTimeout(timeoutId);
        applyModels(SAMBANOVA_FALLBACK_MODELS);
        if (error.name !== 'AbortError') {
            showSambanovaKeyStatus(`モデル取得失敗: ${error.message}`, 'error');
        }
    }
}

async function loadNvidiaModels(savedModel) {
    const select = elements.nvidiaModelSelect;
    select.innerHTML = '<option disabled selected>読み込み中...</option>';
    const apiKey = elements.nvidiaApiKey.value.trim();

    const applyModels = (models) => {
        select.innerHTML = '';
        models.forEach(model => {
            const opt = document.createElement('option');
            opt.value = model.id;
            opt.textContent = model.name || model.id;
            select.appendChild(opt);
        });
        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        } else if (select.options.length > 0) {
            select.selectedIndex = 0;
        }
    };

    if (!apiKey) {
        applyModels(NVIDIA_FALLBACK_MODELS);
        return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetchModels('https://integrate.api.nvidia.com/v1/models', {
            headers: { 'Authorization': `Bearer ${apiKey}` },
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData?.error?.message || errData?.message || `HTTP ${response.status}`);
        }
        const data = await response.json();
        const models = sortNvidiaModels((data.data || [])
            .filter(m => m.id && isNvidiaChatModel(m.id))
            .map(m => ({ id: m.id, name: m.id }))
        );
        if (models.length === 0) {
            throw new Error('利用可能なチャットモデルがありません');
        }
        applyModels(models);
        showNvidiaKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
    } catch (error) {
        clearTimeout(timeoutId);
        applyModels(NVIDIA_FALLBACK_MODELS);
        if (error.name !== 'AbortError') {
            showNvidiaKeyStatus(`モデル取得失敗: ${error.message}`, 'error');
        }
    }
}

async function loadCerebrasModels(savedModel) {
    const select = elements.cerebrasModelSelect;
    select.innerHTML = '<option disabled selected>読み込み中...</option>';
    const apiKey = elements.cerebrasApiKey.value.trim();

    const applyModels = (models) => {
        select.innerHTML = '';
        models.forEach(model => {
            const opt = document.createElement('option');
            opt.value = model.id;
            opt.textContent = model.name || model.id;
            select.appendChild(opt);
        });
        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        } else if (select.options.length > 0) {
            select.selectedIndex = 0;
        }
    };

    if (!apiKey) {
        applyModels(CEREBRAS_FALLBACK_MODELS);
        return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetchModels('https://api.cerebras.ai/v1/models', {
            headers: { 'Authorization': `Bearer ${apiKey}` },
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData?.error?.message || errData?.message || `HTTP ${response.status}`);
        }
        const data = await response.json();
        const models = (data.data || [])
            .filter(m => m.id && isCerebrasChatModel(m.id))
            .map(m => ({ id: m.id, name: m.id }))
            .sort((a, b) => a.id.localeCompare(b.id));
        if (models.length === 0) {
            throw new Error('利用可能なチャットモデルがありません');
        }
        applyModels(models);
        showCerebrasKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
    } catch (error) {
        clearTimeout(timeoutId);
        applyModels(CEREBRAS_FALLBACK_MODELS);
        if (error.name !== 'AbortError') {
            showCerebrasKeyStatus(`モデル取得失敗: ${error.message}`, 'error');
        }
    }
}

async function loadPlaMoModels(savedModel) {
    const select = elements.plamoModelSelect;
    select.innerHTML = '<option disabled selected>読み込み中...</option>';
    const apiKey = elements.plamoApiKey.value.trim();

    const applyModels = (models) => {
        select.innerHTML = '';
        models.forEach(model => {
            const opt = document.createElement('option');
            opt.value = model.id;
            opt.textContent = model.name || model.id;
            select.appendChild(opt);
        });
        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        } else if (select.options.length > 0) {
            select.selectedIndex = 0;
        }
    };

    if (!apiKey) {
        applyModels(PLAMO_FALLBACK_MODELS);
        return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetchModels('https://api.platform.preferredai.jp/v1/models', {
            headers: { 'Authorization': `Bearer ${apiKey}` },
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData?.error?.message || errData?.message || `HTTP ${response.status}`);
        }
        const data = await response.json();
        const models = (data.data || [])
            .filter(m => m.id && isPlaMoChatModel(m.id))
            .map(m => ({ id: m.id, name: m.id }))
            .sort((a, b) => a.id.localeCompare(b.id));
        if (models.length === 0) {
            throw new Error('利用可能なチャットモデルがありません');
        }
        applyModels(models);
        showPlaMoKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
    } catch (error) {
        clearTimeout(timeoutId);
        applyModels(PLAMO_FALLBACK_MODELS);
        if (error.name !== 'AbortError') {
            showPlaMoKeyStatus(`モデル取得失敗: ${error.message}`, 'error');
        }
    }
}

async function loadOpenCodeGoModels(savedModel) {
    const select = elements.opencodeGoModelSelect;
    select.innerHTML = '<option disabled selected>読み込み中...</option>';

    const applyModels = (models) => {
        select.innerHTML = '';
        models.forEach(model => {
            const opt = document.createElement('option');
            opt.value = model.id;
            opt.textContent = model.name || OPENCODE_GO_MODEL_LABELS[model.id] || model.id;
            select.appendChild(opt);
        });
        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        } else if ([...select.options].some(o => o.value === 'qwen3.5-plus')) {
            select.value = 'qwen3.5-plus';
        } else if (select.options.length > 0) {
            select.selectedIndex = 0;
        }
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetchModels('https://opencode.ai/zen/go/v1/models', {
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData?.error?.message || errData?.message || `HTTP ${response.status}`);
        }
        const data = await response.json();
        const models = sortOpenCodeGoModels((data.data || [])
            .filter(m => m.id)
            .map(m => ({ id: m.id, name: OPENCODE_GO_MODEL_LABELS[m.id] || m.id }))
        );
        if (models.length === 0) {
            throw new Error('利用可能なモデルがありません');
        }
        applyModels(models);
        showOpenCodeGoKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
    } catch (error) {
        clearTimeout(timeoutId);
        applyModels(OPENCODE_GO_FALLBACK_MODELS);
        if (error.name !== 'AbortError') {
            showOpenCodeGoKeyStatus(`モデル取得失敗: ${error.message}`, 'error');
        }
    }
}

let lolipopModelsKey = '';
let lolipopModelsRequest = 0;

function resetLolipopModels(message = 'APIキーを入力してモデル一覧を取得') {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = message;
    elements.lolipopModelSelect.replaceChildren(option);
    elements.lolipopModelSelect.disabled = true;
    lolipopModelsKey = '';
}

async function loadLolipopModels(apiKey, savedModel) {
    const request = ++lolipopModelsRequest;
    resetLolipopModels(apiKey ? '読み込み中…' : undefined);
    if (!apiKey) return false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetchModels('https://ai-gateway.lolipop.jp/v1/models', {
            headers: { 'Authorization': `Bearer ${apiKey}` }, signal: controller.signal
        });
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            const code = data?.error?.code;
            throw new Error(`${data?.error?.message || data?.message || `HTTP ${response.status}`}${code ? ` (${code})` : ''}`);
        }
        const data = await response.json();
        const models = Array.isArray(data.data)
            ? [...new Set(data.data.map(model => model?.id).filter(id => typeof id === 'string' && id.trim()))]
            : [];
        if (!models.length) throw new Error('利用可能なモデルがありません。Gateway側のモデル許可設定を確認してください');
        if (request !== lolipopModelsRequest) return false;
        const select = elements.lolipopModelSelect;
        select.replaceChildren();
        for (const id of models) {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = id === 'auto' ? 'auto（Gateway側で自動選択）' : id;
            select.appendChild(option);
        }
        select.value = models.includes(savedModel) ? savedModel : models[0];
        select.disabled = false;
        lolipopModelsKey = apiKey;
        showLolipopKeyStatus(`${models.length}件のモデルを取得しました`, 'success');
        return true;
    } catch (error) {
        if (request !== lolipopModelsRequest) return false;
        resetLolipopModels('モデル一覧を再取得してください');
        showLolipopKeyStatus(`モデル取得失敗: ${error.name === 'AbortError' ? '接続がタイムアウトしました' : error.message}`, 'error');
        return false;
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * 長すぎるモデル名をドロップダウン用に短縮する
 */
function truncateLabel(label, maxLength = 42) {
    if (label.length <= maxLength) {
        return label;
    }

    return `${label.slice(0, maxLength - 1)}…`;
}

/**
 * OpenRouterモデルの表示名をコンパクトに整形する
 */
function formatOpenRouterModelLabel(model) {
    const promptPrice = parseFloat(model.pricing?.prompt ?? '0') * 1_000_000;
    const displayName = (model.name || model.id)
        .replace(/^[^:]+:\s*/, '')
        .replace(/\s+\(free\)$/i, '');
    const priceLabel = promptPrice > 0 ? ` | $${promptPrice.toFixed(2)}/1M` : ' | 無料';

    return truncateLabel(`${displayName}${priceLabel}`);
}

/**
 * 選択中のOpenRouterモデルをツールチップに反映する
 */
function syncOpenRouterModelTitle() {
    const selectedOption = elements.openrouterModelSelect.selectedOptions[0];
    elements.openrouterModelSelect.title = selectedOption ? selectedOption.value : '';
}

async function loadOpenRouterModels(savedModel) {
    const select = elements.openrouterModelSelect;
    select.innerHTML = '<option disabled selected>読み込み中...</option>';

    try {
        const response = await fetchModels('https://openrouter.ai/api/v1/models');
        const data = await response.json();
        const models = (data.data || []).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));

        const freeModels = models.filter(m => parseFloat(m.pricing?.prompt ?? '1') === 0);
        const paidModels = models.filter(m => parseFloat(m.pricing?.prompt ?? '1') > 0);

        select.innerHTML = '';

        // 無料モデルもプロバイダーごとにグループ化（同名モデルを区別するため）
        const freeProviderMap = {};
        freeModels.forEach(m => {
            const providerName = m.id.split('/')[0];
            if (!freeProviderMap[providerName]) freeProviderMap[providerName] = [];
            freeProviderMap[providerName].push(m);
        });

        Object.entries(freeProviderMap).sort().forEach(([providerName, list]) => {
            const group = document.createElement('optgroup');
            group.label = `${providerName}（無料）`;
            list.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = formatOpenRouterModelLabel(m);
                group.appendChild(opt);
            });
            select.appendChild(group);
        });

        // プロバイダーごとにグループ化（有料）
        const providerMap = {};
        paidModels.forEach(m => {
            const providerName = m.id.split('/')[0];
            if (!providerMap[providerName]) providerMap[providerName] = [];
            providerMap[providerName].push(m);
        });

        Object.entries(providerMap).sort().forEach(([providerName, list]) => {
            const group = document.createElement('optgroup');
            group.label = providerName;
            list.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = formatOpenRouterModelLabel(m);
                group.appendChild(opt);
            });
            select.appendChild(group);
        });

        // API一覧に含まれない追加モデルを補完
        const PROVIDER_MODELS = [
            { id: 'meta-llama/llama-4-scout', label: 'Llama 4 Scout 17B | $0.08/1M', group: 'meta-llama' },
            { id: 'meta-llama/llama-4-maverick', label: 'Llama 4 Maverick 17B | $0.18/1M', group: 'meta-llama' },
        ];
        const existingIds = new Set([...select.options].map(o => o.value));
        const extraByGroup = {};
        PROVIDER_MODELS.forEach(m => {
            if (existingIds.has(m.id)) return;
            if (!extraByGroup[m.group]) extraByGroup[m.group] = [];
            extraByGroup[m.group].push(m);
        });
        Object.entries(extraByGroup).forEach(([groupName, list]) => {
            const group = document.createElement('optgroup');
            group.label = groupName;
            list.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = m.label;
                group.appendChild(opt);
            });
            select.appendChild(group);
        });

        // 保存済みモデルを復元
        if (savedModel && [...select.options].some(o => o.value === savedModel)) {
            select.value = savedModel;
        }
    } catch (error) {
        // フェッチ失敗時は静的フォールバック
        select.innerHTML = `
            <optgroup label="無料モデル">
                <option value="google/gemma-4-31b-it:free">Gemma 4 31B | 無料</option>
                <option value="google/gemma-4-26b-a4b-it:free">Gemma 4 26B A4B | 無料</option>
                <option value="nvidia/nemotron-3-super-120b-a12b:free">Nemotron 3 120B | 無料</option>
            </optgroup>
            <optgroup label="google">
                <option value="google/gemini-3.1-flash-lite-preview">Gemini 3.1 Flash Lite | $0.25/1M</option>
                <option value="google/gemini-3.1-pro-preview">Gemini 3.1 Pro | $2.00/1M</option>
            </optgroup>
            <optgroup label="anthropic">
                <option value="anthropic/claude-sonnet-4.6">Claude Sonnet 4.6 | $3.00/1M</option>
                <option value="anthropic/claude-opus-4.6">Claude Opus 4.6 | $5.00/1M</option>
            </optgroup>
            <optgroup label="openai">
                <option value="openai/gpt-5.4-mini">GPT-5.4 Mini | $0.75/1M</option>
                <option value="openai/gpt-5.4">GPT-5.4 | $2.50/1M</option>
            </optgroup>
            <optgroup label="meta-llama">
                <option value="meta-llama/llama-4-scout">Llama 4 Scout 17B | $0.08/1M</option>
                <option value="meta-llama/llama-4-maverick">Llama 4 Maverick 17B | $0.18/1M</option>
                <option value="meta-llama/llama-3.3-70b-instruct">Llama 3.3 70B | $0.12/1M</option>
            </optgroup>
        `;
    }
    selectSavedModel(select, savedModel);
    syncOpenRouterModelTitle();
}

/**
 * 現在のタブの翻訳状態を確認
 */
async function checkTranslationState() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) return;

        await bindTab(tab.id);
        if (tab.url) {
            const url = new URL(tab.url);
            byId('current-host').textContent = url.hostname || (url.protocol === 'file:' ? 'ローカルファイル' : '');
            byId('current-host').title = byId('current-host').textContent;
            restrictedPage = !['http:', 'https:', 'file:'].includes(url.protocol) ||
                url.hostname === 'chromewebstore.google.com';
            renderActions();
            if (restrictedPage) {
                showStatus('このページでは翻訳できません。通常のウェブページで開いてください。', 'info');
                return;
            }
        }
        const response = await chrome.tabs.sendMessage(tab.id, {
            type: 'GET_TRANSLATION_STATE'
        }, { frameId: 0 }).catch(() => null);

        if (response) {
            canRestore = !!response.isTranslated;
            renderActions();
            if (response.isTranslating) {
                activeOperationId = response.operationId;
                setTranslating(true);
                if (response.progress) updateProgress(response.progress.current, response.progress.total, response.progress.phase);
            }
        }
    } catch (error) {
        // Content script がまだ注入されていない場合は無視
    }
}

/**
 * イベントリスナーのセットアップ
 */
function setupEventListeners() {
    setUpNavigation();
    // プロバイダー切り替え
    elements.apiProvider.addEventListener('change', async () => {
        const provider = elements.apiProvider.value;
        updateProviderUI(provider);
        updateOptions();
        markDirty();

        if (provider === 'gemini') {
            const saved = await settingsStorage.get(['apiKey', 'model']);
            if (saved.apiKey) await loadGeminiModels(saved.apiKey, saved.model);
        } else if (provider === 'openrouter') {
            const saved = await settingsStorage.get(['openrouterModel']);
            await loadOpenRouterModels(saved.openrouterModel);
        } else if (provider === 'sambanova') {
            const saved = await settingsStorage.get(['sambanovaModel']);
            await loadSambaNovaModels(saved.sambanovaModel);
        } else if (provider === 'nvidia') {
            const saved = await settingsStorage.get(['nvidiaModel']);
            await loadNvidiaModels(saved.nvidiaModel);
        } else if (provider === 'cerebras') {
            const saved = await settingsStorage.get(['cerebrasModel']);
            await loadCerebrasModels(saved.cerebrasModel);
        } else if (provider === 'plamo') {
            const saved = await settingsStorage.get(['plamoModel']);
            await loadPlaMoModels(saved.plamoModel);
        } else if (provider === 'opencodego') {
            const saved = await settingsStorage.get(['opencodeGoModel']);
            await loadOpenCodeGoModels(saved.opencodeGoModel);
        } else if (provider === 'lolipop') {
            const saved = await settingsStorage.get(['lolipopModel']);
            await loadLolipopModels(elements.lolipopApiKey.value.trim(), saved.lolipopModel);
        } else if (provider === 'lmstudio') {
            const saved = await settingsStorage.get(['lmstudioModel']);
            await loadLMStudioModels(saved.lmstudioModel);
        }

    });

    // Gemini モデル一覧の再取得
    elements.geminiRefresh.addEventListener('click', async () => {
        await loadGeminiModels(elements.apiKey.value.trim(), elements.modelSelect.value);
    });

    // ローカルAPI モデル一覧の再取得
    elements.lmstudioRefresh.addEventListener('click', async () => {
        const btn = elements.lmstudioRefresh;
        btn.disabled = true;
        const originalText = btn.querySelector('.btn-text').textContent;
        btn.querySelector('.btn-text').textContent = '取得中…';
        try {
            await permitEndpoint(elements.lmstudioEndpoint.value || 'http://localhost:1234', true);
            const saved = await settingsStorage.get(['lmstudioModel']);
            await loadLMStudioModels(saved.lmstudioModel);
        } catch (error) {
            showLMStudioKeyStatus(error.message, 'error');
        } finally {
            btn.querySelector('.btn-text').textContent = originalText;
            btn.disabled = false;
        }
    });

    // ローカルAPI エンドポイント変更時はモデル一覧を再取得
    elements.lmstudioEndpoint.addEventListener('change', async () => {
        const saved = await settingsStorage.get(['lmstudioModel']);
        await loadLMStudioModels(saved.lmstudioModel);
    });

    elements.contextParallelism.addEventListener('change', async () => {
        try { await settingsStorage.set({ contextParallelism: normalizeContextParallelism(elements.contextParallelism.value) }); }
        catch (error) { showMessage(elements.settingsStatus, '並列数を保存できませんでした', 'error'); }
    });
    elements.contextAwareParallel.addEventListener('change', async () => {
        try { await settingsStorage.set({ contextAwareParallel: elements.contextAwareParallel.checked }); }
        catch (error) { elements.contextAwareParallel.checked = !elements.contextAwareParallel.checked; showMessage(elements.settingsStatus, '設定を保存できませんでした', 'error'); }
        updateOptions();
    });

    elements.batchSize.addEventListener('change', async () => {
        try { await settingsStorage.set({ batchMaxChars: parseInt(elements.batchSize.value, 10) }); }
        catch { showMessage(elements.settingsStatus, '文字数を保存できませんでした。', 'error'); }
    });

    // APIキーの表示/非表示（Gemini）
    for (const [key] of Object.values(providerFields)) {
        if (key === 'lmstudioEndpoint') continue;
        const suffix = key === 'apiKey' ? '' : key.slice(0, -6);
        const button = elements['toggle' + suffix.charAt(0).toUpperCase() + suffix.slice(1) + 'Key'];
        const field = elements[key];
        const conceal = hidden => {
            field.type = hidden ? 'password' : 'text';
            button.setAttribute('aria-pressed', String(!hidden));
            button.setAttribute('aria-label', hidden ? 'APIキーを表示' : 'APIキーを隠す');
            button.querySelector('span').textContent = hidden ? '表示' : '隠す';
        };
        button.addEventListener('click', () => conceal(field.type !== 'password'));
        field.addEventListener('blur', event => {
            if (event.relatedTarget !== button && field.type === 'text') conceal(true);
        });
        button.addEventListener('blur', () => { if (field.type === 'text') conceal(true); });
    }

    elements.sambanovaRefresh.addEventListener('click', async () => {
        const btn = elements.sambanovaRefresh;
        btn.disabled = true;
        const originalText = btn.querySelector('.btn-text').textContent;
        btn.querySelector('.btn-text').textContent = '取得中…';
        try {
            const saved = await settingsStorage.get(['sambanovaModel']);
            await loadSambaNovaModels(saved.sambanovaModel);
        } finally {
            btn.querySelector('.btn-text').textContent = originalText;
            btn.disabled = false;
        }
    });

    elements.nvidiaRefresh.addEventListener('click', async () => {
        const btn = elements.nvidiaRefresh;
        btn.disabled = true;
        const originalText = btn.querySelector('.btn-text').textContent;
        btn.querySelector('.btn-text').textContent = '取得中…';
        try {
            const saved = await settingsStorage.get(['nvidiaModel']);
            await loadNvidiaModels(saved.nvidiaModel);
        } finally {
            btn.querySelector('.btn-text').textContent = originalText;
            btn.disabled = false;
        }
    });
    elements.cerebrasRefresh.addEventListener('click', async () => {
        const btn = elements.cerebrasRefresh;
        btn.disabled = true;
        const originalText = btn.querySelector('.btn-text').textContent;
        btn.querySelector('.btn-text').textContent = '取得中…';
        try {
            const saved = await settingsStorage.get(['cerebrasModel']);
            await loadCerebrasModels(saved.cerebrasModel);
        } finally {
            btn.querySelector('.btn-text').textContent = originalText;
            btn.disabled = false;
        }
    });
    elements.plamoRefresh.addEventListener('click', async () => {
        const btn = elements.plamoRefresh;
        btn.disabled = true;
        const originalText = btn.querySelector('.btn-text').textContent;
        btn.querySelector('.btn-text').textContent = '取得中…';
        try {
            const saved = await settingsStorage.get(['plamoModel']);
            await loadPlaMoModels(saved.plamoModel);
        } finally {
            btn.querySelector('.btn-text').textContent = originalText;
            btn.disabled = false;
        }
    });
    elements.opencodeGoRefresh.addEventListener('click', async () => {
        const btn = elements.opencodeGoRefresh;
        btn.disabled = true;
        const originalText = btn.querySelector('.btn-text').textContent;
        btn.querySelector('.btn-text').textContent = '取得中…';
        try {
            const saved = await settingsStorage.get(['opencodeGoModel']);
            await loadOpenCodeGoModels(saved.opencodeGoModel);
        } finally {
            btn.querySelector('.btn-text').textContent = originalText;
            btn.disabled = false;
        }
    });

    elements.openrouterModelSelect.addEventListener('change', syncOpenRouterModelTitle);
    elements.lolipopApiKey.addEventListener('input', () => {
        ++lolipopModelsRequest;
        resetLolipopModels();
        if (elements.apiProvider.value === 'lolipop') elements.translateBtn.disabled = true;
    });
    elements.lolipopRefresh.addEventListener('click', async () => {
        const button = elements.lolipopRefresh;
        button.disabled = true;
        try {
            await loadLolipopModels(elements.lolipopApiKey.value.trim(), elements.lolipopModelSelect.value);
        } finally {
            button.disabled = false;
        }
    });

    // 設定保存
    elements.saveSettings.addEventListener('click', saveSettings);

    // 翻訳ボタン
    elements.translateBtn.addEventListener('click', startTranslation);

    // 原文に戻すボタン
    elements.restoreBtn.addEventListener('click', restoreOriginal);

    // キャンセルボタン
    elements.cancelBtn.addEventListener('click', cancelTranslation);

    // 表示設定はAPIキー検証と独立して即時保存する。
    for (const key of ['translationUnderline', 'originalTooltip']) {
        elements[key].addEventListener('change', async () => {
            try {
                await settingsStorage.set({ [key]: elements[key].checked });
            } catch (error) {
                elements[key].checked = !elements[key].checked;
                showStatus('表示設定を保存できませんでした。もう一度お試しください。', 'error');
            }
        });
    }

    // 自動翻訳トグル
    elements.autoTranslate.addEventListener('change', async () => {
        try { await settingsStorage.set({ autoTranslate: elements.autoTranslate.checked }); }
        catch {
            elements.autoTranslate.checked = !elements.autoTranslate.checked;
            showStatus('自動翻訳の設定を保存できませんでした。', 'error');
        }
    });

    // 詳細ログトグル
    elements.verboseLog.addEventListener('change', async () => {
        try { await settingsStorage.set({ verboseLog: elements.verboseLog.checked }); }
        catch {
            elements.verboseLog.checked = !elements.verboseLog.checked;
            showMessage(elements.adminStatus, 'ログの設定を保存できませんでした。', 'error');
        }
    });

    // 使用量表示トグル
    byId('refresh-usage').addEventListener('click', loadUsage);

    // 使用量リセット
    elements.clearUsage.addEventListener('click', handleClearUsage);

    // 翻訳キャッシュクリア
    elements.clearCache.addEventListener('click', handleClearCache);

    // サイト別キャッシュ表示トグル
    elements.cacheSitesPanel.addEventListener('toggle', () => { if (elements.cacheSitesPanel.open) loadCacheSites(); });

    // ログ表示トグル
    byId('log-section').addEventListener('toggle', () => { if (byId('log-section').open) loadLogs(); });
    byId('refresh-logs').addEventListener('click', loadLogs);

    // ログクリア
    elements.clearLogs.addEventListener('click', handleClearLogs);

    // ログレベルフィルター
    document.querySelectorAll('.log-chip input').forEach(input => {
        input.addEventListener('change', () => {
            const chip = input.closest('.log-chip');
            if (input.checked) {
                logFilter.levels.add(input.value);
                chip.classList.add('active');
            } else {
                logFilter.levels.delete(input.value);
                chip.classList.remove('active');
            }
            renderFilteredLogs();
        });
    });

    // ログソースフィルター
    document.querySelectorAll('.log-src-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.log-src-btn').forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-pressed', 'false');
            });
            btn.setAttribute('aria-pressed', 'true');
            btn.classList.add('active');
            logFilter.source = btn.dataset.source;
            renderFilteredLogs();
        });
    });

    // Content / 拡張からの進捗メッセージを受信
    chrome.runtime.onMessage.addListener((message, sender) => {
        if (sender?.tab || activeTabId == null || message.tabId !== activeTabId ||
            (activeDocumentId && message.documentId !== activeDocumentId) ||
            (activeOperationId && message.operationId !== activeOperationId)) return;
        if (message.type === 'TRANSLATION_PROGRESS') {
            updateProgress(message.current, message.total, message.phase);
        }
        if (message.type === 'TRANSLATION_COMPLETE') {
            onTranslationComplete();
        }
        if (message.type === 'TRANSLATION_SKIPPED') {
            setTranslating(false);
            elements.progressContainer.classList.add('hidden');
            showStatus(message.reason === 'ja-page' ? '日本語ページのため翻訳をスキップしました' : '翻訳対象の表示を待っています', 'info');
        }
        if (message.type === 'TRANSLATION_CANCELLED') {
            setTranslating(false);
            checkTranslationState();
            elements.progressContainer.classList.add('hidden');
        }
        if (message.type === 'TRANSLATION_ERROR') {
            onTranslationError(message.error);
        }
    });
}

/**
 * 設定を保存する
 */
async function saveSettings() {
    if (saving || translatingNow) return;
    saving = true;
    elements.saveSettings.disabled = true;
    elements.connections.inert = true;
    elements.discard.disabled = true;
    try { await commitSettings(); }
    finally {
        saving = false;
        elements.connections.inert = false;
        elements.discard.disabled = false;
        renderActions();
    }
}

async function commitSettings() {
    const provider = elements.apiProvider.value;
    const apiKey = elements.apiKey.value.trim();
    const openrouterApiKey = elements.openrouterApiKey.value.trim();
    const sambanovaApiKey = elements.sambanovaApiKey.value.trim();
    const nvidiaApiKey = elements.nvidiaApiKey.value.trim();
    const cerebrasApiKey = elements.cerebrasApiKey.value.trim();
    const plamoApiKey = elements.plamoApiKey.value.trim();
    const opencodeGoApiKey = elements.opencodeGoApiKey.value.trim();
    const lolipopApiKey = elements.lolipopApiKey.value.trim();
    const lmstudioEndpoint = (elements.lmstudioEndpoint.value || 'http://localhost:1234').trim();
    const lmstudioModel = elements.lmstudioModelSelect.value;
    const lmstudioSourceLang = elements.lmstudioSourceLang.value;
    const model = elements.modelSelect.value;
    const openrouterModel = elements.openrouterModelSelect.value;
    const sambanovaModel = elements.sambanovaModelSelect.value;
    const nvidiaModel = elements.nvidiaModelSelect.value;
    const cerebrasModel = elements.cerebrasModelSelect.value;
    const plamoModel = elements.plamoModelSelect.value;
    const opencodeGoModel = elements.opencodeGoModelSelect.value;
    let lolipopModel = elements.lolipopModelSelect.value;

    let activeKey, showKeyStatusFn, activeModel;
    if (provider === 'openrouter') {
        activeKey = openrouterApiKey;
        activeModel = openrouterModel;
        showKeyStatusFn = (msg, type) => showOpenrouterKeyStatus(msg, type);
    } else if (provider === 'sambanova') {
        activeKey = sambanovaApiKey;
        activeModel = sambanovaModel;
        showKeyStatusFn = (msg, type) => showSambanovaKeyStatus(msg, type);
    } else if (provider === 'nvidia') {
        activeKey = nvidiaApiKey;
        activeModel = nvidiaModel;
        showKeyStatusFn = (msg, type) => showNvidiaKeyStatus(msg, type);
    } else if (provider === 'cerebras') {
        activeKey = cerebrasApiKey;
        activeModel = cerebrasModel;
        showKeyStatusFn = (msg, type) => showCerebrasKeyStatus(msg, type);
    } else if (provider === 'plamo') {
        activeKey = plamoApiKey;
        activeModel = plamoModel;
        showKeyStatusFn = (msg, type) => showPlaMoKeyStatus(msg, type);
    } else if (provider === 'opencodego') {
        activeKey = opencodeGoApiKey;
        activeModel = opencodeGoModel;
        showKeyStatusFn = (msg, type) => showOpenCodeGoKeyStatus(msg, type);
    } else if (provider === 'lolipop') {
        activeKey = lolipopApiKey;
        activeModel = lolipopModel;
        showKeyStatusFn = showLolipopKeyStatus;
    } else if (provider === 'lmstudio') {
        activeKey = lmstudioEndpoint;
        activeModel = lmstudioModel;
        showKeyStatusFn = (msg, type) => showLMStudioKeyStatus(msg, type);
    } else {
        activeKey = apiKey;
        activeModel = model;
        showKeyStatusFn = (msg, type) => showKeyStatus(msg, type);
    }

    if (!activeKey) {
        const label = provider === 'lmstudio' ? 'エンドポイントを入力してください' : 'APIキーを入力してください';
        showKeyStatusFn(label, 'error');
        elements[providerFields[provider][0]].focus();
        return;
    }

    const googleTranslateApiKey = elements.googleTranslateApiKey.value.trim();
    const googlePreviewEnabled = elements.googlePreviewEnabled.checked;
    if (googlePreviewEnabled && !googleTranslateApiKey) {
        showMessage(elements.settingsStatus, 'Googleで仮翻訳するにはGoogle Cloud TranslationのAPIキーを入力してください', 'error');
        elements.googleTranslateApiKey.focus();
        return;
    }
    if (provider === 'lolipop') {
        // 未取得のキーでは、保存前に許可モデルを取得する。初回は保存ボタンだけでも設定できる。
        if (lolipopModelsKey !== lolipopApiKey || elements.lolipopModelSelect.disabled) {
            if (!await loadLolipopModels(lolipopApiKey, lolipopModel)) return;
        }
        lolipopModel = elements.lolipopModelSelect.value;
        activeModel = lolipopModel;
    }
    if (provider === 'lmstudio') {
        try { await permitEndpoint(lmstudioEndpoint, true); }
        catch (error) { showLMStudioKeyStatus(error.message, 'error'); return; }
    }
    const saveBtn = elements.saveSettings;
    const originalText = saveBtn.querySelector('.btn-text').textContent;
    saveBtn.querySelector('.btn-text').textContent = '接続確認中…';
    saveBtn.disabled = true;

    const selected = {
        gemini: { apiKey, model }, openrouter: { openrouterApiKey, openrouterModel },
        sambanova: { sambanovaApiKey, sambanovaModel }, nvidia: { nvidiaApiKey, nvidiaModel },
        cerebras: { cerebrasApiKey, cerebrasModel }, plamo: { plamoApiKey, plamoModel },
        opencodego: { opencodeGoApiKey, opencodeGoModel }, lolipop: { lolipopApiKey, lolipopModel },
        lmstudio: { lmstudioEndpoint, lmstudioModel, lmstudioSourceLang }
    };
    let saved = false;
    try {
        const translationRevision = newId();
        await settingsStorage.set({
            ...selected[provider], apiProvider: provider, translationRevision,
            googlePreviewEnabled, googleTranslateApiKey
        });
        saved = true;
        savedRevision = translationRevision;
        providerDirty = elements.apiProvider.value !== provider;
        showConnection({ ...selected[provider], apiProvider: provider, googlePreviewEnabled });
        showMessage(elements.settingsStatus, '保存しました。接続を確認しています…', 'info');
        const response = await sendRuntimeMessageWithTimeout({
            type: 'TEST_API_KEY',
            apiKey: activeKey,
            model: activeModel,
            provider
        });

        if (response.success && response.isValid) {
            showMessage(elements.settingsStatus, '保存しました。接続を確認できました。', 'success');
            if (currentPanel === 'settings' && !providerDirty) {
                switchPanel('translate');
                if (!restrictedPage) showStatus('設定を保存し、接続を確認しました。', 'success');
            }
        } else {
            const detail = response.error || '接続できませんでした。';
            showMessage(elements.settingsStatus, `設定は保存済みです。${detail}`, 'error');
        }
    } catch (error) {
        showMessage(elements.settingsStatus, saved ? '設定は保存済みです。接続確認が完了しませんでした。' : `保存できませんでした。${error.message}`, saved ? 'info' : 'error');
    } finally {
        saveBtn.querySelector('.btn-text').textContent = originalText;
        saveBtn.disabled = false;
    }
}

/**
 * 翻訳を開始する
 */
async function startTranslation() {
    if (providerDirty || !configured || restrictedPage || translatingNow) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
        showStatus('アクティブなタブが見つかりません', 'error');
        return;
    }

    const targetLang = elements.targetLang.value;
    await bindTab(tab.id);
    activeOperationId = newId();
    setTranslating(true);

    try {
        // Content script にメッセージを送信
        // Content script がまだ読み込まれていない場合は注入する
        try {
            await sendTabMessageWithTimeout(tab.id, { type: 'GET_TRANSLATION_STATE' }, 5000);
        } catch {
            // Content script を注入
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content/content.js']
            });
            await chrome.scripting.insertCSS({
                target: { tabId: tab.id },
                files: ['styles/content.css']
            });
            // 少し待ってからメッセージを送る
            await new Promise(resolve => setTimeout(resolve, 200));
        }

        const response = await sendTabMessageWithTimeout(tab.id, {
            type: 'START_TRANSLATION', operationId: activeOperationId, translationRevision: savedRevision,
            targetLang,
            batchMaxChars: resolveBatchMaxChars(parseInt(elements.batchSize.value, 10)),
            contextAwareParallel: elements.contextAwareParallel.checked, contextParallelism: normalizeContextParallelism(elements.contextParallelism.value)
        });

        if (response?.alreadyTranslating) activeOperationId = response.operationId;
        if (!response?.success) {
            onTranslationError(response?.error || '翻訳に失敗しました');
        }
    } catch (error) {
        onTranslationError(error.message);
    }
}

/**
 * 翻訳をキャンセルする
 */
async function cancelTranslation() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    try {
        await chrome.tabs.sendMessage(tab.id, { type: 'CANCEL_TRANSLATION' }, { frameId: 0 });
        setTranslating(false);
        showStatus('翻訳をキャンセルしました。', 'info');
        await checkTranslationState();
    } catch (error) {
        setTranslating(false);
    }
}

/**
 * 原文に戻す
 */
async function restoreOriginal() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    try {
        await chrome.tabs.sendMessage(tab.id, { type: 'RESTORE_ORIGINAL' }, { frameId: 0 });
        canRestore = false;
        renderActions();
        showStatus('原文に戻しました', 'success');
    } catch (error) {
        showStatus('復元に失敗しました: ' + error.message, 'error');
    }
}

/**
 * 翻訳中の状態を設定する
 */
function setTranslating(translating) {
    translatingNow = translating;
    renderActions();
    elements.progressContainer.classList.toggle('hidden', !translating);
    elements.cancelBtn.classList.toggle('hidden', !translating);
    if (translating) {
        elements.progressPercent.textContent = '';
        elements.progressText.textContent = '翻訳を準備中…';
        byId('progress-bar').removeAttribute('aria-valuenow');
        elements.statusMessage.classList.add('hidden');
    }
}

/**
 * 進捗を更新する
 */
function updateProgress(current, total, phase) {
    if (!Number.isFinite(current) || !Number.isFinite(total) || total <= 0) return;
    if (!translatingNow) setTranslating(true);
    const percent = Math.min(100, Math.max(0, Math.round(current / total * 100)));
    elements.progressFill.style.width = `${percent}%`;
    elements.progressPercent.textContent = `${percent}%`;
    byId('progress-bar').setAttribute('aria-valuenow', String(percent));
    elements.progressText.textContent = `${phase === 'finalizing' ? '仕上げ中' : '翻訳中'}　${current} / ${total}件`;
}

/**
 * 翻訳完了時の処理
 */
function onTranslationComplete() {
    canRestore = true;
    setTranslating(false);
    elements.progressContainer.classList.add('hidden');
    showStatus('翻訳が完了しました。', 'success');
}

/**
 * 翻訳エラー時の処理
 */
function onTranslationError(error) {
    setTranslating(false);
    elements.progressContainer.classList.add('hidden');
    showStatus(`翻訳できませんでした。${error}`, 'error');
    checkTranslationState();
}

// A previous success timer must never hide a newer error.
const messageTimers = new WeakMap();
function showMessage(node, message, type) {
    clearTimeout(messageTimers.get(node));
    node.textContent = message;
    node.classList.remove('hidden', 'info', 'success', 'error');
    node.classList.add(type);
    if (type === 'success') {
        messageTimers.set(node, setTimeout(() => node.classList.add('hidden'), 4000));
    }
}
function showStatus(message, type) { showMessage(elements.statusMessage, message, type); }
const keyMessage = node => (message, type) => showMessage(node, message, type);
const showKeyStatus = keyMessage(elements.keyStatus);
const showOpenrouterKeyStatus = keyMessage(elements.openrouterKeyStatus);
const showSambanovaKeyStatus = keyMessage(elements.sambanovaKeyStatus);
const showNvidiaKeyStatus = keyMessage(elements.nvidiaKeyStatus);
const showCerebrasKeyStatus = keyMessage(elements.cerebrasKeyStatus);
const showPlaMoKeyStatus = keyMessage(elements.plamoKeyStatus);
const showOpenCodeGoKeyStatus = keyMessage(elements.opencodeGoKeyStatus);
const showLolipopKeyStatus = keyMessage(elements.lolipopKeyStatus);
const showLMStudioKeyStatus = keyMessage(elements.lmstudioKeyStatus);

/**
 * ログを読み込む（最大200件取得してフィルタリング用にキャッシュ）
 */
async function loadLogs() {
    try {
        const response = await sendRuntimeMessageWithTimeout({
            type: 'GET_LOGS',
            limit: 200
        });

        if (!response.success) {
            elements.logList.innerHTML = '<p class="log-empty">ログの取得に失敗しました</p>';
            return;
        }

        allFetchedLogs = response.logs || [];
        renderFilteredLogs();
    } catch (error) {
        elements.logList.innerHTML = '<p class="log-empty">ログの取得に失敗しました</p>';
    }
}

/**
 * 現在のフィルター条件でログを再描画する
 */
function renderFilteredLogs() {
    const filtered = allFetchedLogs.filter(log =>
        logFilter.levels.has(log.level) &&
        (logFilter.source === 'all' || log.source === logFilter.source)
    );

    if (filtered.length === 0) {
        elements.logList.innerHTML = '<p class="log-empty">ログはありません</p>';
        return;
    }

    elements.logList.innerHTML = filtered.map(log => {
        const time = new Date(log.timestamp).toLocaleString('ja-JP', {
            month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        const detailHtml = log.detail
            ? `<div class="log-detail">${escapeHtml(log.detail)}</div>`
            : '';
        return `
            <div class="log-entry">
                <div class="log-entry-header">
                    <span class="log-badge ${log.level}">${log.level}</span>
                    <span class="log-source">${escapeHtml(log.source)}</span>
                    <span class="log-time">${time}</span>
                </div>
                <div class="log-message">${escapeHtml(log.message)}</div>
                ${detailHtml}
            </div>
        `;
    }).join('');
}

/**
 * ログをクリアする
 */
async function clearData(button, question, message, refresh) {
    if (!window.confirm(question)) return;
    button.disabled = true;
    try {
        const reply = await sendRuntimeMessageWithTimeout(message);
        if (!reply?.success) throw new Error(reply?.error || '削除できませんでした。');
        await refresh();
        showMessage(elements.adminStatus, '削除しました。', 'success');
    } catch (error) {
        showMessage(elements.adminStatus, error.message, 'error');
    } finally { button.disabled = false; }
}

function handleClearLogs() {
    return clearData(elements.clearLogs, '記録したログをすべて削除しますか？', { type: 'CLEAR_LOGS' }, loadLogs);
}

function handleClearCache() {
    return clearData(elements.clearCache, '全サイトの翻訳キャッシュを削除しますか？ 再翻訳時に API 料金が発生する場合があります。',
        { type: 'CLEAR_CACHE' }, loadCacheSites);
}

/**
 * サイト別キャッシュ一覧を読み込んで表示する
 */
async function loadCacheSites() {
    try {
        const response = await sendRuntimeMessageWithTimeout({ type: 'GET_CACHE_SITES' });
        if (!response.success || !response.sites || response.sites.length === 0) {
            elements.cacheSitesList.innerHTML = '<div class="cache-site-empty">キャッシュされたサイトはありません</div>';
            return;
        }
        renderCacheSites(response.sites);
    } catch {
        elements.cacheSitesList.innerHTML = '<div class="cache-site-empty">読み込みに失敗しました</div>';
    }
}

/**
 * サイト一覧をDOMに描画する
 */
function renderCacheSites(sites) {
    const list = elements.cacheSitesList;
    list.innerHTML = '';
    for (const site of sites) {
        const sizeKB = (site.size / 1024).toFixed(1);
        const row = document.createElement('div');
        row.className = 'cache-site-row';
        const host = document.createElement('span');
        host.className = 'cache-site-host';
        host.textContent = site.host;
        host.title = site.host;
        const stats = document.createElement('span');
        stats.className = 'cache-site-stats';
        stats.textContent = `${site.count}件　${sizeKB} KiB / ${((site.maxBytes || 20 * 1024 * 1024) / 1024 / 1024).toFixed(0)} MiB`;
        const button = document.createElement('button');
        button.className = 'cache-site-delete';
        button.textContent = '削除';
        button.setAttribute('aria-label', `${site.host} のキャッシュを削除`);
        button.addEventListener('click', () => clearData(button, `${site.host} の翻訳キャッシュを削除しますか？`,
            { type: 'CLEAR_CACHE', host: site.host }, loadCacheSites));
        row.append(host, stats, button);
        list.appendChild(row);
    }
}

/**
 * 使用量をリセットする
 */
function handleClearUsage() {
    return clearData(elements.clearUsage, '全モデルの使用量をリセットしますか？', { type: 'CLEAR_USAGE' }, loadUsage);
}

async function loadUsage() {
    try {
        const response = await sendRuntimeMessageWithTimeout({ type: 'GET_USAGE' });
        if (!response.success || !response.usage) {
            elements.usageContent.innerHTML = '<p class="usage-empty">使用データがありません</p>';
            return;
        }
        renderUsage(response.usage, response.pricing || {});
    } catch (error) {
        elements.usageContent.innerHTML = '<p class="usage-empty">データの取得に失敗しました</p>';
    }
}

/**
 * 使用量データを描画する
 */
function renderUsage(usage, pricing) {
    // モデルごとのコストを計算
    let totalCost = 0;
    const modelRows = Object.entries(usage.byModel || {}).map(([model, data]) => {
        const price = pricing[model];
        const cost = price
            ? (data.inputTokens * price.input + data.outputTokens * price.output) / 1_000_000
            : null;
        if (cost !== null) totalCost += cost;
        return { model, data, cost };
    });

    const formatTokens = n => n >= 1_000_000
        ? (n / 1_000_000).toFixed(2) + 'M'
        : n >= 1000
            ? (n / 1000).toFixed(1) + 'K'
            : String(n);

    const formatCost = c => {
        if (c === null) return '未集計';
        if (c === 0) return '$0';
        return c < 0.0001 ? '$0.0001 未満' : `$${c.toFixed(4)}`;
    };

    const since = new Date(usage.since).toLocaleString('ja-JP', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit'
    });

    const modelRowsHtml = modelRows.map(({ model, data, cost }) => `
        <div class="usage-model-row">
            <span class="usage-model-name">${escapeHtml(model)}</span>
            <span class="usage-model-tokens">${formatTokens(data.inputTokens)} in / ${formatTokens(data.outputTokens)} out</span>
            <span class="usage-model-cost">${formatCost(cost)}</span>
        </div>
    `).join('');

    elements.usageContent.innerHTML = `
        <div class="usage-cost-row">
            <span class="usage-cost-label">推定コスト</span>
            <span class="usage-cost-value">${formatCost(modelRows.some(row => row.cost !== null) ? totalCost : null)}</span>
            <span class="usage-cost-note">単価を登録したモデルのみ集計</span>
        </div>
        <div class="usage-stats">
            <div class="usage-stat">
                <span class="usage-stat-value">${formatTokens(usage.totalInputTokens)}</span>
                <span class="usage-stat-label">入力トークン</span>
            </div>
            <div class="usage-stat">
                <span class="usage-stat-value">${formatTokens(usage.totalOutputTokens)}</span>
                <span class="usage-stat-label">出力トークン</span>
            </div>
            <div class="usage-stat">
                <span class="usage-stat-value">${usage.totalRequests.toLocaleString()}</span>
                <span class="usage-stat-label">リクエスト</span>
            </div>
        </div>
        ${modelRows.length > 0 ? `<div class="usage-models">${modelRowsHtml}</div>` : ''}
        <div class="usage-since">計測開始: ${since}</div>
    `;
}

/**
 * HTMLエスケープ
 */
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function withTimeout(promise, timeoutMs, label) {
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            setTimeout(() => reject(new Error(`${label} がタイムアウトしました (${Math.round(timeoutMs / 1000)}秒)`)), timeoutMs);
        })
    ]);
}

function sendRuntimeMessageWithTimeout(message, timeoutMs = MESSAGE_TIMEOUT_MS) {
    return withTimeout(chrome.runtime.sendMessage(message), timeoutMs, '拡張機能との通信');
}

function sendTabMessageWithTimeout(tabId, message, timeoutMs = MESSAGE_TIMEOUT_MS) {
    return withTimeout(chrome.tabs.sendMessage(tabId, message, { frameId: 0 }), timeoutMs, 'ページとの通信');
}
