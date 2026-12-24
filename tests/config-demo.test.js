// Config + demo-simulation tests. The demo must always label itself and
// must never claim a model answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, readParams } from '../server/config.js';
import { demoCompletion, DEMO_LABEL } from '../server/demo.js';

const params = readParams();

test('params.json provides sane defaults', () => {
    const c = loadConfig({}, params);
    assert.equal(c.port, params.port);
    assert.equal(c.modelName, params.model.name);
    assert.equal(c.temperatureByMode.trader, 0.4);
    assert.equal(c.maxPromptChars, 6000);
    assert.equal(c.apiKey, '');
});

test('environment overrides params', () => {
    const c = loadConfig(
        { PORT: '4000', QWEN_MODEL: 'other-model', QWEN_BASE_URL: 'https://example.test/v1' },
        params);
    assert.equal(c.port, 4000);
    assert.equal(c.modelName, 'other-model');
    assert.equal(c.baseUrl, 'https://example.test/v1');
});

test('demo resolution: no key -> demo, key -> real, env forces either way', () => {
    assert.equal(loadConfig({}, params).demo, true);
    assert.equal(loadConfig({ QWEN_API_KEY: 'k' }, params).demo, false);
    assert.equal(loadConfig({ QWEN_API_KEY: 'k', NEXORA_DEMO: '1' }, params).demo, true);
    assert.equal(loadConfig({ NEXORA_DEMO: '0' }, params).demo, false);
    const noDemoParams = { ...params, demo: { enabledWhenNoKey: false } };
    assert.equal(loadConfig({}, noDemoParams).demo, false);
});

test('invalid configuration is rejected loudly', () => {
    assert.throws(() => loadConfig({ PORT: '99999' }, params), /port/);
    assert.throws(() => loadConfig({ PORT: 'abc' }, params), /port/);
    const badTemp = structuredClone(params);
    badTemp.model.temperatureByMode.dev = 3;
    assert.throws(() => loadConfig({}, badTemp), /temperatureByMode\.dev/);
    const badRate = structuredClone(params);
    badRate.rateLimit.max = 0;
    assert.throws(() => loadConfig({}, badRate), /rateLimit/);
});

test('every demo reply labels itself a simulation in the first line', () => {
    for (const mode of ['dev', 'trader', 'social']) {
        const out = demoCompletion(mode, 'hello there', {});
        assert.ok(out.startsWith(DEMO_LABEL), mode);
        assert.match(out, /no AI model was called/);
        assert.match(out, /QWEN_API_KEY/);
    }
});

test('demo replies are deterministic and echo the prompt (truncated)', () => {
    const a = demoCompletion('dev', 'explain closures', { language: 'python' });
    assert.equal(a, demoCompletion('dev', 'explain closures', { language: 'python' }));
    assert.match(a, /explain closures/);
    assert.match(a, /preferred language: python/);
    const long = demoCompletion('social', 'x'.repeat(1000), {});
    assert.ok(long.length < 700, 'echo is truncated');
});

test('trader demo gives no market view and disclaims advice', () => {
    const out = demoCompletion('trader', 'buy everything now', {});
    assert.match(out, /no market view/);
    assert.match(out, /not financial advice/);
});
