import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
    translateBatch,
    prewarmLocalModel,
    resetPrewarmCache,
    isPlamo3TranslateModel
} from '../utils/lmstudio.js';

const root = process.env.GEMITRANS_TEST_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const noop = () => {};
const event = () => ({ addListener: noop });
const log = { info: noop, warn: noop, error: noop };

test('local PLaMo sends one PFML3 completion per nonempty source and preserves order', async () => {
    const requests = [];
    const usage = [];
    const streamed = [];
    const model = 'plamo-3-translate';
    const result = await translateBatch(
        ['Save', ' ', 'Open <|plamo:tag|>', 'Incomplete'],
        'ja', 'http://127.0.0.1:8000', model, value => usage.push(value), 'ja',
        {
            onItem: (idx, text) => streamed.push([idx, text]),
            requestFetch: async (url, options) => {
                const body = JSON.parse(options.body);
                requests.push({ url, body });
                const index = requests.length - 1;
                return Response.json({
                    choices: [{ text: ['保存', '開く', '未完'][index], finish_reason: index === 2 ? 'length' : 'stop' }],
                    usage: { prompt_tokens: 12, completion_tokens: 2 }
                });
            }
        }
    );

    assert.deepEqual(result, ['保存', ' ', '開く', null]);
    assert.equal(requests.length, 3);
    for (const { url, body } of requests) {
        assert.equal(url, 'http://127.0.0.1:8000/v1/completions');
        assert.equal(body.model, model);
        assert.equal(body.messages, undefined);
        assert.equal(body.cache_prompt, true);
        assert.ok(body.max_tokens >= 48 && body.max_tokens <= 1024);
        assert.match(body.prompt, /^<\|plamo:tag\|>dataset<\|plamo:msg\|>translation/);
        assert.match(body.prompt, /<\|plamo:tag\|>output<\|plamo:key\|>lang<\|plamo:val\|>ja<\|plamo:msg\|>$/);
        assert.deepEqual(body.stop, ['<|plamo:tag|>', '<|plamo:bos|>']);
    }
    assert.ok(requests[0].body.prompt.includes('<|plamo:msg|>Save<|plamo:tag|>'));
    assert.ok(requests[1].body.prompt.includes('Open <\u200B|plamo:tag|>'));
    assert.deepEqual(usage, Array(3).fill({ inputTokens: 12, outputTokens: 2 }));
    assert.deepEqual(streamed, [[0, '保存'], [1, ' '], [2, '開く']]);
});

test('local PLaMo bounds max_tokens tightly for short and very long texts', async () => {
    const seen = [];
    await translateBatch(
        ['OK', 'A'.repeat(2000)],
        'ja', 'http://127.0.0.1:8080', 'plamo-3-translate-0.8b', null, 'en',
        {
            concurrency: 1,
            requestFetch: async (_url, options) => {
                seen.push(JSON.parse(options.body).max_tokens);
                return Response.json({ choices: [{ text: '訳', finish_reason: 'stop' }] });
            }
        }
    );
    assert.equal(seen[0], Math.ceil(2 * 1.5) + 48);
    assert.equal(seen[1], 1024);
});

test('prewarmLocalModel calls /models/load with cooldown, ignores non-PLaMo and failures', async () => {
    resetPrewarmCache();
    const calls = [];
    const okFetch = async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return { ok: true };
    };

    assert.equal(await prewarmLocalModel('http://127.0.0.1:8080/', 'gemitrans-gemma4', { fetchImpl: okFetch, now: 1000 }), false);
    assert.equal(calls.length, 0);

    assert.equal(await prewarmLocalModel('http://127.0.0.1:8080/', 'plamo-3-translate-0.8b', { fetchImpl: okFetch, now: 1000 }), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://127.0.0.1:8080/models/load');
    assert.deepEqual(calls[0].body, { model: 'plamo-3-translate-0.8b' });

    // Cooldown suppresses immediate repeat
    assert.equal(await prewarmLocalModel('http://127.0.0.1:8080', 'plamo-3-translate-0.8b', { fetchImpl: okFetch, now: 5000 }), false);
    assert.equal(calls.length, 1);

    // After cooldown expires it fires again
    assert.equal(await prewarmLocalModel('http://127.0.0.1:8080', 'plamo-3-translate-0.8b', { fetchImpl: okFetch, now: 35000 }), true);
    assert.equal(calls.length, 2);

    // Network errors fail silently
    assert.equal(await prewarmLocalModel('http://127.0.0.1:8080', 'plamo-3-translate-0.8b', {
        fetchImpl: async () => { throw new TypeError('offline'); },
        now: 70000
    }), false);

    // Ollama fallback: 404 on /models/load triggers /api/generate empty-prompt prewarm
    const ollamaCalls = [];
    const ollamaOk = await prewarmLocalModel('http://127.0.0.1:11434', 'plamo-3-translate-0.8b:latest', {
        now: 1000,
        fetchImpl: async (url, init) => {
            ollamaCalls.push({ url, body: JSON.parse(init.body) });
            if (url.endsWith('/models/load')) return { ok: false, status: 404 };
            return { ok: true, status: 200 };
        }
    });
    assert.equal(ollamaOk, true);
    assert.equal(ollamaCalls.length, 2);
    assert.equal(ollamaCalls[1].url, 'http://127.0.0.1:11434/api/generate');
    assert.deepEqual(ollamaCalls[1].body, {
        model: 'plamo-3-translate-0.8b:latest', prompt: '', keep_alive: '5m', stream: false
    });
});

test('background uses 6-way parallelism, streams TRANSLATION_ITEM, and shares cache across pages for PLaMo 3', async () => {
    const sent = [];
    const gate = deferred();
    let active = 0;
    let peak = 0;
    let listCalls = 0;

    const storage = {
        get: async () => ({
            apiProvider: 'lmstudio',
            lmstudioEndpoint: 'http://127.0.0.1:8080',
            lmstudioModel: 'plamo-3-translate-0.8b'
        }),
        set: async () => {},
        remove: async () => {}
    };
    const fetchMock = async (_url, init) => {
        const body = JSON.parse(init.body);
        const source = body.prompt.match(/input<\|plamo:msg\|>([^<]+)/)[1];
        peak = Math.max(peak, ++active);
        try {
            if (source !== 'First') await gate.promise;
            return Response.json({ choices: [{ text: `訳:${source}`, finish_reason: 'stop' }] });
        } finally {
            active--;
        }
    };
    const timers = new Map();
    let timerSeq = 0;
    const s = {
        URL, AbortController,
        setTimeout: fn => { const id = ++timerSeq; timers.set(id, fn); return id; },
        clearTimeout: id => { timers.delete(id); },
        fetch: fetchMock,
        isPlamo3TranslateModel,
        isGemma4Model: () => false,
        isGemma4E2BModel: () => false,
        isHyMT2SmallModel: () => false,
        lmstudioTranslateBatch: translateBatch,
        lmstudioListModels: async () => { listCalls++; return ['plamo-3-translate-0.8b']; },
        prewarmLocalModel: async () => true,
        checkBatchCache: async texts => ({ cached: new Map(), uncached: texts.map((_, i) => i) }),
        touchBatchCache: async () => {},
        saveBatchToCache: async () => {},
        logger: log,
        chrome: {
            storage: { local: storage, onChanged: event() },
            runtime: { onInstalled: event(), onMessage: event() },
            webNavigation: { onHistoryStateUpdated: event() },
            tabs: { onUpdated: event(), sendMessage: async (...args) => { sent.push(args); } }
        }
    };
    vm.runInNewContext(read('background/background.js').replace(/^import .*;\n/gm, '') +
        '\nglobalThis.api = { handleTranslate, translationScope };', s);

    // Scope ignores pathname/title/reference/role for PLaMo 3 so shared nav/UI hits cache across pages
    const scopeA = s.api.translationScope('lmstudio', 'plamo-3-translate-0.8b', 'pfml3-auto', 'http://127.0.0.1:8080',
        { hostname: 'docs.example', pathname: '/page-a', title: 'Page A', reference: 'Ref A' }, 'link');
    const scopeB = s.api.translationScope('lmstudio', 'plamo-3-translate-0.8b', 'pfml3-auto', 'http://127.0.0.1:8080',
        { hostname: 'docs.example', pathname: '/page-b', title: 'Page B', reference: 'Ref B' }, 'button');
    assert.equal(scopeA, scopeB);

    const sender = { tab: { id: 9, url: 'https://docs.example/page-a' }, frameId: 0 };
    const firstJob = new Promise(resolve => s.api.handleTranslate({
        texts: ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'],
        targetLang: '日本語',
        host: 'docs.example',
        pageContext: { hostname: 'docs.example', pathname: '/page-a', title: 'Page A' },
        previewRequestId: '1:1',
        sourcePageUrl: sender.tab.url
    }, resolve, sender));

    try {
        // Wait for "First" to finish (releasing its slot to "Seventh") so 6 requests sit in-flight concurrently
        const hasEarlyFirst = () => sent.some(([, msg]) => msg.type === 'TRANSLATION_ITEM'
            && msg.entries.some(e => e.index === 0 && e.text === '訳:First'));
        for (let i = 0; i < 40 && (peak < 6 || !hasEarlyFirst()); i++) {
            await new Promise(r => setImmediate(r));
        }
        // 6-way parallelism active and "First" already streamed before remaining items finish
        assert.equal(peak, 6);
        assert.ok(hasEarlyFirst());
    } finally {
        gate.resolve();
    }

    const res1 = await firstJob;
    assert.equal(res1.success, true);
    assert.deepEqual(Array.from(res1.translatedTexts), ['訳:First', '訳:Second', '訳:Third', '訳:Fourth', '訳:Fifth', '訳:Sixth', '訳:Seventh']);
    assert.equal(listCalls, 1);

    // Second page on the same site reuses memory cache and skips /v1/models lookup (5 min TTL)
    const secondSender = { tab: { id: 9, url: 'https://docs.example/page-b' }, frameId: 0 };
    const res2 = await new Promise(resolve => s.api.handleTranslate({
        texts: ['First', 'Second'],
        targetLang: '日本語',
        host: 'docs.example',
        pageContext: { hostname: 'docs.example', pathname: '/page-b', title: 'Page B' },
        sourcePageUrl: secondSender.tab.url
    }, resolve, secondSender));
    assert.equal(res2.success, true);
    assert.deepEqual(Array.from(res2.translatedTexts), ['訳:First', '訳:Second']);
    assert.equal(listCalls, 1);
});

test('content prioritizes viewport items while preserving UI groups and applies streamed TRANSLATION_ITEM immediately', async () => {
    let listener;
    const nodes = [];
    const sent = [];
    const pendingTranslate = deferred();
    const documentListeners = new Map();

    function makeEl(tag, rect) {
        const attrs = new Map();
        const el = {
            tagName: tag, nodeType: 1, isConnected: true, parentElement: null,
            style: {}, className: '', childNodes: [],
            classList: { add: noop, remove: noop, contains: () => false },
            getAttribute: k => attrs.get(k) ?? null,
            setAttribute: (k, v) => attrs.set(k, v),
            removeAttribute: k => attrs.delete(k),
            closest: () => null,
            getBoundingClientRect: () => rect,
            appendChild(child) { this.childNodes.push(child); child.parentElement = this; return child; },
            contains: n => n.parentElement === el
        };
        Object.defineProperty(el, 'textContent', {
            get: () => el.childNodes.map(n => n.textContent).join(''),
            set: v => { el.childNodes = [{ textContent: v, isConnected: true, parentElement: el }]; }
        });
        return el;
    }

    const body = makeEl('BODY', { top: 0, bottom: 3000, width: 1000, height: 3000 });
    body.innerText = 'English article with offscreen footer and visible content.';

    function addNode(text, rect, role) {
        const parent = makeEl('P', rect);
        parent.parentElement = body;
        const node = { textContent: text, isConnected: true, nodeType: 3, parentElement: parent };
        parent.childNodes.push(node);
        nodes.push(node);
        return { node, text, role };
    }

    const farTop = addNode('Far below paragraph', { top: 2400, bottom: 2500, width: 400, height: 100 }, 'body');
    const nearItem = addNode('Near viewport paragraph', { top: 1100, bottom: 1200, width: 400, height: 100 }, 'body');
    const visibleItem = addNode('Visible hero heading', { top: 100, bottom: 160, width: 400, height: 60 }, 'h1');
    const groupVisible = addNode('Option Visible', { top: 200, bottom: 230, width: 120, height: 30 }, 'option@group-1');
    const groupOffscreen = addNode('Option Below', { top: 2600, bottom: 2630, width: 120, height: 30 }, 'option@group-1');

    const document = {
        body, title: 'Demo', documentElement: { lang: 'en' }, activeElement: null,
        addEventListener: (t, fn) => documentListeners.set(t, fn),
        createRange: () => ({ selectNodeContents: noop }),
        querySelector: () => null,
        createElement: tag => makeEl(tag, { top: 0, bottom: 0, width: 0, height: 0 }),
        createTreeWalker: (subRoot, type, filter) => {
            const underRoot = n => { for (let el = n.parentElement; el; el = el.parentElement) if (el === subRoot) return true; return false; };
            const found = type === 4 ? nodes.filter(n => n.isConnected && underRoot(n) && (!filter || filter.acceptNode(n) === 1)) : [];
            let i = 0;
            return { nextNode: () => found[i++] || null };
        }
    };
    const sandbox = {
        document,
        window: { innerHeight: 800, getSelection: () => null },
        location: { hostname: 'demo.example', pathname: '/', href: 'https://demo.example/' },
        performance,
        CSS: { highlights: new Map() },
        Highlight: class extends Set {},
        getComputedStyle: () => ({}),
        chrome: {
            storage: { local: { get: async () => ({}) }, onChanged: event() },
            runtime: {
                onMessage: { addListener: fn => { listener = fn; } },
                sendMessage: async msg => {
                    sent.push(msg);
                    if (msg.type === 'TRANSLATE') return pendingTranslate.promise;
                    return { success: true };
                }
            }
        },
        Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 },
        NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
        MutationObserver: class { observe() {} disconnect() {} },
        setTimeout, clearTimeout, Event: class {}
    };
    sandbox.window.top = sandbox.window;
    const expose = 'globalThis.api = { prioritizeViewportItems, translatePage, cancelTranslation, state };';
    vm.runInNewContext(read('content/content.js').replace('} // end of multi-injection guard', expose + '\n}'), sandbox);

    // 1. Direct unit check of viewport prioritization + UI group preservation
    const ordered = sandbox.api.prioritizeViewportItems([farTop, nearItem, visibleItem, groupVisible, groupOffscreen]);
    assert.deepEqual(
        ordered.map(x => x.text),
        ['Visible hero heading', 'Option Visible', 'Option Below', 'Near viewport paragraph', 'Far below paragraph']
    );

    // 2. End-to-end streaming TRANSLATION_ITEM updates DOM before batch finishes
    const progressEvents = [];
    const job = sandbox.api.translatePage('日本語', 3000, (cur, tot, phase) => progressEvents.push([cur, tot, phase]));
    await tick();

    const translateMsg = sent.find(m => m.type === 'TRANSLATE');
    assert.ok(translateMsg);
    // Visible item comes first in the batch sent to background
    assert.equal(translateMsg.texts[0], 'Visible hero heading');

    // Deliver single streamed item while batch is still pending
    listener({
        type: 'TRANSLATION_ITEM',
        requestId: translateMsg.previewRequestId,
        entries: [{ index: 0, text: '見えている見出し' }]
    }, {}, noop);

    assert.equal(visibleItem.node.textContent, '見えている見出し');
    assert.equal(farTop.node.textContent, 'Far below paragraph');
    assert.equal(progressEvents[0][0], 1);

    // Cancel discards subsequent late streamed items
    sandbox.api.cancelTranslation();
    listener({
        type: 'TRANSLATION_ITEM',
        requestId: translateMsg.previewRequestId,
        entries: [{ index: 4, text: 'キャンセル後の遅延訳' }]
    }, {}, noop);
    assert.equal(farTop.node.textContent, 'Far below paragraph');

    pendingTranslate.resolve({ success: true, translatedTexts: translateMsg.texts.map(t => '訳:' + t) });
    await job;
});

test('manifest grants host permissions for local API endpoints', () => {
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.host_permissions.includes('http://localhost/*'));
    assert.ok(manifest.host_permissions.includes('http://127.0.0.1/*'));
});
