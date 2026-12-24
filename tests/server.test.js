// Server integration tests with a stubbed upstream provider.
// No real API key, no network: fetchImpl is injected into createApp.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/server.js';
import { loadConfig, readParams } from '../server/config.js';

const params = readParams();
const baseEnv = { PORT: '0' };

function testConfig(env = {}) {
    const c = loadConfig({ ...baseEnv, ...env }, params);
    c.rateLimit = { windowMs: 60000, max: 1000 }; // never throttle tests
    return c;
}

async function withServer(config, fetchImpl, fn) {
    const server = createApp(config, fetchImpl).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        await fn(base);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

const post = (base, body) => fetch(`${base}/api/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
});

test('health reports demo mode honestly when no key is configured', async () => {
    await withServer(testConfig(), fetch, async (base) => {
        const r = await fetch(`${base}/api/health`);
        assert.equal(r.status, 200);
        const body = await r.json();
        assert.equal(body.ok, true);
        assert.equal(body.demo, true);
        assert.equal(body.keyConfigured, false);
        assert.equal(body.model, null);
        assert.deepEqual(body.modes, ['dev', 'trader', 'social']);
    });
});

test('demo completion works without a key and labels itself', async () => {
    await withServer(testConfig(), fetch, async (base) => {
        const r = await post(base, { mode: 'dev', prompt: 'explain closures' });
        assert.equal(r.status, 200);
        const body = await r.json();
        assert.equal(body.demo, true);
        assert.match(body.content, /^\[Demo simulation — no AI model was called\]/);
    });
});

test('demo disabled + no key is an honest 503, never a fake answer', async () => {
    await withServer(testConfig({ NEXORA_DEMO: '0' }), fetch, async (base) => {
        const r = await post(base, { mode: 'dev', prompt: 'hi' });
        assert.equal(r.status, 503);
        const body = await r.json();
        assert.match(body.error, /missing QWEN_API_KEY/);
        assert.equal(body.content, undefined);
    });
});

test('validation errors are 400 before any upstream call', async () => {
    let upstreamCalls = 0;
    const spy = async () => { upstreamCalls++; throw new Error('must not be called'); };
    await withServer(testConfig({ QWEN_API_KEY: 'test-key' }), spy, async (base) => {
        assert.equal((await post(base, { mode: 'dev', prompt: ' ' })).status, 400);
        assert.equal((await post(base, { mode: 'nope', prompt: 'hi' })).status, 400);
    });
    assert.equal(upstreamCalls, 0);
});

test('real mode forwards model, temperature and key to upstream only', async () => {
    let seen;
    const stub = async (url, init) => {
        seen = { url, init };
        return {
            ok: true,
            json: async () => ({ choices: [{ message: { content: 'real answer' } }] })
        };
    };
    await withServer(testConfig({ QWEN_API_KEY: 'secret-test-key' }), stub, async (base) => {
        const r = await post(base, { mode: 'trader', prompt: 'idea', options: {} });
        assert.equal(r.status, 200);
        const body = await r.json();
        assert.equal(body.content, 'real answer');
        assert.equal(body.demo, false);
        assert.ok(!JSON.stringify(body).includes('secret-test-key'));
    });
    assert.match(seen.url, /\/chat\/completions$/);
    assert.equal(seen.init.headers.Authorization, 'Bearer secret-test-key');
    const sent = JSON.parse(seen.init.body);
    assert.equal(sent.model, params.model.name);
    assert.equal(sent.temperature, 0.4); // trader temperature from params.json
    assert.match(sent.messages[0].content, /not financial advice/);
});

test('upstream failure maps to 502 without leaking provider detail', async () => {
    const stub = async () => ({
        ok: false, status: 500,
        text: async () => 'provider internal detail with key material'
    });
    await withServer(testConfig({ QWEN_API_KEY: 'k' }), stub, async (base) => {
        const r = await post(base, { mode: 'dev', prompt: 'hi' });
        assert.equal(r.status, 502);
        const body = await r.json();
        assert.ok(!JSON.stringify(body).includes('provider internal detail'));
    });
});

test('upstream timeout maps to 504', async () => {
    const stub = (url, init) => new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
        });
    });
    const config = testConfig({ QWEN_API_KEY: 'k' });
    config.upstreamTimeoutMs = 30;
    await withServer(config, stub, async (base) => {
        const r = await post(base, { mode: 'dev', prompt: 'hi' });
        assert.equal(r.status, 504);
    });
});

test('static frontend is served; server source, tests and .git are not', async () => {
    await withServer(testConfig(), fetch, async (base) => {
        assert.equal((await fetch(`${base}/`)).status, 200);
        assert.equal((await fetch(`${base}/app.html`)).status, 200);
        assert.equal((await fetch(`${base}/js/main.js`)).status, 200);
        assert.equal((await fetch(`${base}/server/server.js`)).status, 404);
        assert.equal((await fetch(`${base}/tests/prompts.test.js`)).status, 404);
        assert.equal((await fetch(`${base}/eval/run-eval.mjs`)).status, 404);
        assert.equal((await fetch(`${base}/.git/config`)).status, 404);
    });
});
