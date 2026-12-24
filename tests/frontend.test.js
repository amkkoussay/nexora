// Frontend pure-logic tests: formatting/escaping, i18n parity, state.
// These run in Node — the modules under test touch no DOM at import time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, renderMarkdownLite, formatResponse } from '../js/format.js';
import { translations, translate, LANGUAGES } from '../js/i18n.js';
import state, { createState, isValidMode } from '../js/state.js';

test('escapeHtml neutralizes markup', () => {
    assert.equal(
        escapeHtml('<script>alert("x")</script> & \'y\''),
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;');
});

test('markdown-lite renders fenced code and escapes everything else', () => {
    const out = renderMarkdownLite('before <b>bold</b>\n```python\nprint("<hi>")\n```\nafter');
    assert.match(out, /before &lt;b&gt;bold&lt;\/b&gt;/);
    assert.match(out, /class="language-python"/);
    assert.match(out, /print\(&quot;&lt;hi&gt;&quot;\)/);
    assert.ok(!out.includes('<b>bold</b>'));
});

test('social card escapes model text and platform label', () => {
    const out = formatResponse('social', '<img src=x onerror=alert(1)>', { platform: 'twitter' });
    assert.match(out.content, /Twitter/);
    assert.ok(!out.content.includes('<img'));
    assert.match(out.content, /&lt;img/);
});

test('dev/trader responses go through markdown-lite', () => {
    assert.match(formatResponse('dev', 'line1\nline2').content, /line1<br>line2/);
});

test('en and ar translations have identical key sets', () => {
    assert.deepEqual(LANGUAGES.sort(), ['ar', 'en']);
    assert.deepEqual(
        Object.keys(translations.ar).sort(),
        Object.keys(translations.en).sort());
    for (const lang of LANGUAGES) {
        for (const [key, value] of Object.entries(translations[lang])) {
            assert.ok(value.trim().length > 0, `${lang}:${key} is empty`);
        }
    }
});

test('translate falls back to English, then to the key', () => {
    assert.equal(translate('ar', 'copy.button'), translations.ar['copy.button']);
    assert.equal(translate('fr', 'copy.button'), translations.en['copy.button']);
    assert.equal(translate('en', 'no.such.key'), 'no.such.key');
    assert.match(translate('en', 'demo.notice'), /Demo simulation/);
});

test('createState returns independent defaults', () => {
    const a = createState();
    const b = createState();
    a.currentMode = 'trader';
    a.devOptions.language = 'python';
    a.conversation.push('x');
    assert.equal(b.currentMode, 'dev');
    assert.equal(b.devOptions.language, 'javascript');
    assert.equal(b.conversation.length, 0);
    assert.equal(state.currentMode, 'dev');
    assert.equal(isValidMode('social'), true);
    assert.equal(isValidMode('admin'), false);
});
