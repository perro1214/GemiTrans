// Run the production content script against real Chrome DOM and history changes.
// Browser extension messaging and the translation service are the only stand-ins.
let onMessage;
let finishPrevious;
const requests = [];
const errors = [];
window.addEventListener('error', e => errors.push(e.message));
window.addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
const extension = {
    runtime: {
        onMessage: { addListener(fn) { onMessage = fn; } },
        async sendMessage(message) {
            if (message.type !== 'TRANSLATE') return {success: true};
            requests.push(...message.texts);
            if (message.texts.includes('Pending article')) await new Promise(resolve => { finishPrevious = resolve; });
            return { success: true, translatedTexts: message.texts.map(s => '訳文 ' + s) };
        }
    },
    storage: { local: {get: async () => ({})}, onChanged: {addListener() {}} }
};
const send = message => new Promise(resolve => onMessage(message, {}, resolve));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = (condition, label) => { if (!condition) throw new Error(label); };
const article = () => document.querySelector('main');
const checkText = text => check(article().textContent === '訳文 ' + text, text + ' → ' + article().textContent);
async function start() {
    const pageKey = location.href;
    await send({ type: 'TRANSLATION_PAGE_CHANGED', pageKey });
    const reply = await send({ type: 'START_TRANSLATION', automatic: true, pageKey,
        targetLang: '日本語', batchMaxChars: 3000 });
    check(reply.started, 'automatic start ' + location.hash);
    await wait(20);
}
async function testNavigation() {
    await start();
    checkText('Initial article');
    const badge = document.getElementById('llm-translate-badge');
    check(getComputedStyle(badge).fontFamily.includes('GemiTrans Inter'), 'badge font');
    check(!getComputedStyle(article()).fontFamily.includes('GemiTrans'), 'page font changed');
    for (const [family, sample] of [['GemiTrans Inter', '50%'], ['GemiTrans Noto Sans CJK JP', '翻訳中']]) {
        const faces = await document.fonts.load(`600 13px "${family}"`, sample);
        check(faces.length === 1 && faces[0].status === 'loaded', family + ' in page');
    }
    history.pushState({}, '', '#/second');
    article().textContent = 'Pending article';
    await start();
    check(finishPrevious, 'request in flight');
    history.pushState({}, '', '#/third');
    article().textContent = 'Third article';
    await start();
    finishPrevious();
    await wait(100);
    checkText('Third article');

    const back = new Promise(resolve => addEventListener('popstate', resolve, {once: true}));
    history.back();
    await back;
    check(location.hash === '#/second', 'browser back');
    article().textContent = 'Second article';
    await start();
    checkText('Second article');

    const next = document.createElement('body');
    next.innerHTML = '<main>Replaced body</main><div translate="no">Private copy</div>';
    document.body.replaceWith(next);
    await wait(700);
    checkText('Replaced body');

    for (const text of ['First part', 'More parts', 'More words', 'Final answer']) {
        article().firstChild.data = text;
        await wait(30);
    }
    await wait(1800);
    checkText('Final answer');
    check(!requests.includes('More words') && !requests.includes('Private copy'), 'intermediate or excluded content');
    check(requests.filter(t => t === 'Final answer').length === 1, 'duplicate dispatch');

    const editable = document.createElement('p');
    editable.setAttribute('contenteditable', 'true');
    editable.textContent = 'Draft text';
    document.body.append(editable);
    await wait(700);
    check(!requests.includes('Draft text'), 'editor exclusion');
    editable.removeAttribute('contenteditable');
    await wait(700);
    check(editable.textContent === '訳文 Draft text', 'now readable');

    await send({type: 'RESTORE_ORIGINAL'});
    check(article().textContent === 'Final answer', 'restore latest original');
    article().textContent = 'Left untranslated';
    await wait(1800);
    check(!requests.includes('Left untranslated'), 'restore stops watching');
    check(!errors.length, errors.join(', '));
    document.body.dataset.test = 'pass';
}
window.addEventListener('load', () => testNavigation().catch(error => {
    document.body.dataset.test = 'failed';
    document.body.dataset.reason = String(error);
}));
