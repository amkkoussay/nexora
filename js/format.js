// js/format.js
// Pure response-formatting helpers (no DOM, no network), split out of
// api.js so they can be unit-tested in Node.

export function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Minimal, dependency-free renderer: escapes HTML, turns ```lang fenced
 * blocks into the app's existing .code-block markup, and preserves line
 * breaks. Model text is always escaped first — it is never trusted HTML.
 */
export function renderMarkdownLite(text) {
    const fenceRegex = /```(\w*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let out = '';
    let match;

    while ((match = fenceRegex.exec(text)) !== null) {
        out += escapeHtml(text.slice(lastIndex, match.index)).replace(/\n/g, '<br>');
        const lang = match[1] || 'plaintext';
        const code = escapeHtml(match[2]);
        out += `<div class="code-block"><button class="copy-btn" data-lang-key="copy.button">Copy</button><pre><code class="language-${lang}">${code}</code></pre></div>`;
        lastIndex = fenceRegex.lastIndex;
    }
    out += escapeHtml(text.slice(lastIndex)).replace(/\n/g, '<br>');
    return out;
}

/**
 * Turns raw model text into the {content, type} shape the UI layer expects.
 */
export function formatResponse(mode, rawText, options = {}) {
    if (mode === 'social') {
        const platform = options.platform || 'twitter';
        const label = platform.charAt(0).toUpperCase() + platform.slice(1);
        return {
            type: 'html',
            content: `<div class="social-outputs"><div class="social-card">
                <div class="social-card-header">
                    <h4>${escapeHtml(label)}</h4>
                    <button class="copy-btn" data-copy-target="social-${escapeHtml(platform)}" data-lang-key="copy.button">Copy</button>
                </div>
                <p id="social-${escapeHtml(platform)}">${escapeHtml(rawText)}</p>
            </div></div>`
        };
    }

    return { type: 'html', content: renderMarkdownLite(rawText) };
}
