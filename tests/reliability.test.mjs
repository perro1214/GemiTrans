import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseBatchResponse } from '../utils/translation.js';

test('duplicate, zero and out-of-bounds numbers cannot replace unambiguous entries', () => {
  const raw = '[1] first\n [1] second\n[0] bad\n[2] preserved\n[3] outside';
  assert.deepEqual(parseBatchResponse(raw, 2), [null, 'preserved']);
});

for (const client of ['gemini', 'openrouter', 'sambanova', 'cerebras', 'plamo', 'nvidia', 'opencodego', 'lolipop', 'lmstudio']) {
  test(client + ' does not fan out HTTP 403 to individual requests', async () => {
    const { translateBatch } = await import('../utils/' + client + '.js');
    let calls = 0;
    const requestFetch = async () => {
      calls++;
      return Response.json({ error: { message: 'forbidden' } }, { status: 403 });
    };
    const args = [['First', 'Second', 'Third'], '日本語', 'test', 'fixture-model', null];
    if (client === 'lmstudio') args.push('en');
    try {
      const results = await translateBatch(...args, { requestFetch });
      assert.deepEqual(results, [null, null, null]);
    } catch (error) {
      assert.equal(error.status, 403);
    }
    assert.equal(calls, 1);
  });
}

for (const name of ['gemitrans-gemma4', 'gemitrans-gemma4-e2b', 'gemitrans-hymt2']) {
  test(name + ' only stops other models on explicit switch', () => {
    const run = (action, exists = true) => execFileSync('bash', ['-c', `
      ssh() {
        echo "mock $*"
        if [[ "$*" == *"container inspect"* ]]; then return "$EXISTS"; fi
        if [[ "$*" == *"wsl -e bash"* ]]; then cat; fi
        return 0
      }
      curl() { return 0; }
      source "$1" "$2"
    `, 'test', 'scripts/' + name + '-server.sh', action], {
      encoding: 'utf8', timeout: 3000,
      env: { PATH: '/usr/bin:/bin', GEMITRANS_SSH_HOST: 'mock.invalid', EXISTS: exists ? '0' : '1' }
    });
    for (const action of ['start', 'restart', 'stop']) {
      const log = run(action);
      assert.ok(log.includes('docker ' + action + ' ' + name));
      assert.doesNotMatch(log, /docker rm/);
      if (action !== 'stop') assert.doesNotMatch(log, /docker stop/);
    }
    const first = run('start', false);
    assert.match(first, /docker run -d/);
    assert.doesNotMatch(first, /docker (?:stop|rm)/);
    const switched = run('switch');
    assert.equal(switched.match(/docker stop/g)?.length, 2);
    assert.doesNotMatch(switched, /docker rm/);
    assert.ok(!switched.split('\n').includes('mock mock.invalid docker stop ' + name));
  });
}

function popupFixture() {
  const listeners = [];
  const node = () => ({ addEventListener() {}, setAttribute() {}, removeAttribute() {}, classList: { toggle() {}, add() {}, remove() {} },
    querySelector: () => ({}), style: {} });
  const fields = new Map(), grants = [];
  const sandbox = {
    URL, document: { addEventListener() {}, querySelectorAll: () => [],
      getElementById(id) { if (!fields.has(id)) fields.set(id, node()); return fields.get(id); } },
    chrome: { storage: {local: {}},
      permissions: { request: async ({origins}) => { grants.push(...origins); return true; } },
      runtime: {onMessage: {addListener: fn => listeners.push(fn)}},
      webNavigation: {getFrame: async () => ({documentId:'active-doc'})} }
  };
  runInNewContext(readFileSync('popup/popup.js', 'utf8') +
    '\nsetupEventListeners(); activeOperationId = "active-op"; globalThis.api = { bindTab, permitEndpoint, setTranslating };', sandbox);
  return { ...sandbox.api, fields, grants, notify: listeners[0] };
}

test('host permission request is limited to the selected protocol and host', async () => {
  const h = popupFixture();
  await h.permitEndpoint('http://local.example:1234/path', true);
  await assert.rejects(h.permitEndpoint('https://user:secret@local.example', true));
  await assert.rejects(h.permitEndpoint('file:///bad', true));
  await assert.rejects(h.permitEndpoint('https://*.example', true));
  assert.deepEqual(h.grants, ['http://local.example/*']);
});

test('only matching worker notifications can stop progress in the popup', async () => {
  const h = popupFixture();
  await h.bindTab(7);
  h.setTranslating(true);
  const valid = { type: 'TRANSLATION_CANCELLED', tabId: 7, documentId: 'active-doc', operationId: 'active-op' };
  for (const change of [{ tabId: 8 }, { documentId: 'old' }, { operationId: 'old' }]) {
    h.notify({ ...valid, ...change }, {});
    assert.equal(h.fields.get('translate-btn').disabled, true);
  }
  h.notify(valid, { tab: { id: 7 } });
  assert.equal(h.fields.get('translate-btn').disabled, true);
  h.notify(valid, {});
  assert.equal(h.fields.get('translate-btn').disabled, false);
});
