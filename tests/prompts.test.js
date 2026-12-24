// Contract tests for mode prompts and request validation.
// No API key and no network: these pin the exact instructions each mode
// sends to the model, including the trader mode's safety reminder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODES, isValidMode, buildSystemPrompt, validateCompletionRequest }
    from '../server/prompts.js';

test('the three modes are dev, trader, social', () => {
    assert.deepEqual(MODES, ['dev', 'trader', 'social']);
    assert.equal(isValidMode('dev'), true);
    assert.equal(isValidMode('nope'), false);
    assert.equal(isValidMode(undefined), false);
});

test('dev prompt carries the preferred language and fence instruction', () => {
    const p = buildSystemPrompt('dev', { language: 'python' });
    assert.match(p, /preferred language is python/);
    assert.match(p, /```python/);
    assert.match(buildSystemPrompt('dev'), /preferred language is javascript/);
});

test('trader prompt flags biases and always disclaims financial advice', () => {
    const p = buildSystemPrompt('trader');
    assert.match(p, /FOMO/);
    assert.match(p, /not financial advice/);
});

test('social prompt asks for exactly one post, no preamble', () => {
    const p = buildSystemPrompt('social', { platform: 'linkedin', tone: 'casual' });
    assert.match(p, /ONE casual-toned post for linkedin/);
    assert.match(p, /Return only the post text/);
    assert.match(buildSystemPrompt('social'), /professional-toned post for twitter/);
});

test('unknown mode throws instead of silently defaulting', () => {
    assert.throws(() => buildSystemPrompt('nope'), /Unknown mode: nope/);
});

test('validation accepts a well-formed request', () => {
    const r = validateCompletionRequest({ mode: 'dev', prompt: ' hi ', options: { language: 'python' } });
    assert.equal(r.ok, true);
    assert.equal(r.mode, 'dev');
    assert.deepEqual(r.options, { language: 'python' });
    assert.deepEqual(validateCompletionRequest({ mode: 'social', prompt: 'x' }).options, {});
});

test('validation rejects empty prompts and unknown modes with 400', () => {
    for (const body of [
        { mode: 'dev', prompt: '' },
        { mode: 'dev', prompt: '   ' },
        { mode: 'dev' },
        { mode: 'dev', prompt: 42 },
        null,
        undefined
    ]) {
        const r = validateCompletionRequest(body);
        assert.equal(r.ok, false, JSON.stringify(body));
        assert.equal(r.status, 400);
    }
    const bad = validateCompletionRequest({ mode: 'nope', prompt: 'hi' });
    assert.equal(bad.ok, false);
    assert.match(bad.error, /Unknown mode: nope/);
    assert.equal(validateCompletionRequest({ mode: 'dev', prompt: 'hi', options: [] }).ok, false);
});
