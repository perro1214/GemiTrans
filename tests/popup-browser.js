// Supply only the extension boundary. Chrome renders the actual popup HTML and CSS.
const scenario = location.hash.slice(1);
const $ = id => document.getElementById(id);
const errors = [];
window.addEventListener('error', e => errors.push(e.message));
window.addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
const sample = scenario === 'first' ? {} : {
    apiProvider: 'gemini', apiKey: 'fixture-key', model: 'gemini-2.5-flash',
    targetLang: '日本語', translationRevision: 'saved'
};
const usage = {
    totalInputTokens: 18920, totalOutputTokens: 4410, totalRequests: 42,
    byModel: { 'gemini-2.5-flash': { inputTokens: 18920, outputTokens: 4410 } },
    since: '2026-12-01T00:00:00Z'
};
const page = { id: 12, url: 'https://docs.example.org/article' };
const messages = [];
let receive;
let job;
let restored = false;
let confirmed = false;
window.confirm = () => confirmed;
window.fetch = async () => Response.json({
    models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] }],
    data: [{ id: 'example-model' }]
});

const extension = {
    storage: { local: {
        get: async keys => Object.fromEntries(keys.map(key => [key, sample[key]])),
        set: async changes => Object.assign(sample, changes)
    }},
    commands: { getAll: async () => [{ name: 'translate-page', shortcut: 'Alt+T' }] },
    webNavigation: { getFrame: async () => ({ documentId: 'main-doc' }) },
    permissions: { contains: async () => true, request: async () => true },
    tabs: {
        query: async () => [page],
        sendMessage: async (_id, message) => {
            if (message.type === 'START_TRANSLATION') job = message;
            if (message.type === 'RESTORE_ORIGINAL') restored = true;
            if (message.type === 'GET_TRANSLATION_STATE' && scenario === 'progress') {
                return { isTranslating: true, operationId: 'started', progress: { current: 61, total: 100 } };
            }
            return { success: true };
        }
    },
    runtime: {
        onMessage: { addListener: fn => { receive = fn; } },
        sendMessage: async message => {
            messages.push(message);
            if (message.type === 'GET_USAGE') return { success: true, usage,
                pricing: { 'gemini-2.5-flash': { input: 0.30, output: 2.50 } } };
            if (message.type === 'GET_CACHE_SITES') return { success: true, sites: [
                { host: 'docs.example.org', size: 102400, count: 184 }
            ] };
            if (message.type === 'GET_LOGS') return { success: true, logs: [] };
            return { success: true, isValid: true };
        }
    }
};

const tick = () => new Promise(resolve => setTimeout(resolve, 12));
const visible = id => !!$(id).getClientRects().length;
const check = (ok, label) => { if (!ok) throw new Error(label); };
const setField = (id, value) => {
    $(id).value = value;
    $(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const notify = (type, props = {}) => receive({ type, tabId: page.id, documentId: 'main-doc',
    operationId: job.operationId, ...props }, {});
function checkWidth() {
    const width = document.body.clientWidth;
    check(width === 392 && document.body.scrollWidth <= width, 'unexpected popup width or horizontal scroll');
    for (const el of document.querySelectorAll('button,select,input')) {
        if (el.getClientRects().length) check(el.getBoundingClientRect().right <= width, 'overflow ' + el.id);
    }
}

async function test() {
    await document.fonts.ready;
    await tick();
    checkWidth();
    check(document.body.scrollHeight <= 600, 'initial actions exceed popup height');
    if (scenario === 'dark') {
        check(matchMedia('(prefers-color-scheme: dark)').matches, 'dark scheme');
    } else if (scenario === 'first') {
        check(visible('setup-btn') && !visible('translate-btn'), 'unconfigured state');
    } else if (scenario === 'progress') {
        check(visible('cancel-btn') && $('progress-percent').textContent === '61%', 'restore progress');
    } else if (scenario === 'settings') {
        $('tab-settings').click();
        check(visible('api-key') && $('api-key').type === 'password', 'masked API key');
    } else if (scenario === 'usage') {
        $('tab-usage').click();
        await tick();
        check($('usage-content').textContent.includes('42'), 'usage totals');
    } else if (scenario === 'test') {
        check(!visible('setup-btn') && visible('translate-btn'), 'configured state');
        check($('current-host').textContent === 'docs.example.org', 'host only');
        check($('target-lang').options.length >= 30, 'target languages');
        setField('target-lang', 'Deutsch');
        await tick();
        check(sample.targetLang === 'Deutsch' && sample.translationRevision === 'saved', 'language autosave');
        $('translate-btn').click();
        await tick();
        check(job?.targetLang === 'Deutsch' && visible('cancel-btn'), 'translation starts');
        notify('TRANSLATION_PROGRESS', {current: 4, total: 8});
        check($('progress-bar').getAttribute('aria-valuenow') === '50', 'progress updates');
        notify('TRANSLATION_COMPLETE');
        check(visible('restore-btn') && !visible('cancel-btn'), 'translation completes');
        $('restore-btn').click();
        await tick();
        check(restored && !visible('restore-btn'), 'original restored');
        $('tab-translate').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        check(visible('settings-section') && $('tab-settings') === document.activeElement, 'keyboard navigation');
        $('toggle-key').click();
        check($('api-key').type === 'text', 'show key');
        $('toggle-key').click();
        check($('api-key').type === 'password', 'conceal key');
        for (const option of $('api-provider').options) {
            setField('api-provider', option.value);
            await tick();
            checkWidth();
            check(visible(option.value === 'lmstudio' ? 'lmstudio-endpoint' :
                option.value === 'gemini' ? 'api-key' : option.value.replace('opencodego', 'opencode-go') + '-api-key'),
                'provider field ' + option.value);
        }
        check(sample.apiProvider === 'gemini' && visible('discard-settings'), 'draft isolated');
        $('discard-settings').click();
        await tick();
        check($('api-provider').value === 'gemini', 'discard draft');
        $('google-preview-enabled').click();
        check(visible('google-translate-api-key'), 'conditional fields');
        $('google-preview-enabled').click();
        $('save-settings').click();
        await tick();
        check(visible('translate-section') && sample.apiProvider === 'gemini', 'save and return');
        $('tab-usage').click();
        $('cache-sites-panel').open = true;
        await tick();
        const remove = document.querySelector('.cache-site-delete');
        remove.click();
        await tick();
        check(!messages.some(m => m.type === 'CLEAR_CACHE'), 'cancel site removal');
        confirmed = true;
        remove.click();
        await tick();
        check(messages.some(m => m.type === 'CLEAR_CACHE' && m.host === 'docs.example.org'), 'site removal scope');
    }
    checkWidth();
    check(!errors.length, errors.join(', '));
    document.body.dataset.test = 'pass';
}
window.addEventListener('load', () => test().catch(error => {
    document.body.dataset.test = 'failed';
    document.body.dataset.reason = String(error);
}));
