// server/prompts.js
// Mode definitions, system-prompt construction, and request validation.
// Pure functions with no I/O, so they are unit-testable without a key.

export const MODES = ['dev', 'trader', 'social'];

export function isValidMode(mode) {
    return MODES.includes(mode);
}

const SYSTEM_PROMPTS = {
    dev: (options) =>
        `You are an expert senior software engineer embedded in a developer tool called Nexora. ` +
        `The user's preferred language is ${options.language || 'javascript'}. ` +
        `Explain, refactor, or debug whatever code or question they send. Be concise and technically precise. ` +
        `When you show code, use a markdown fenced code block with the language tag (e.g. \`\`\`${options.language || 'javascript'}).`,
    trader: () =>
        `You are a markets analyst assistant inside a trading-companion app called Nexora. ` +
        `Analyze the trade idea or market sentiment the user describes. Flag emotional biases (like FOMO or revenge trading) ` +
        `when you see them, give a rough risk/reward read, and always close with a short reminder that this is not financial advice.`,
    social: (options) =>
        `You are a social media copywriter inside Nexora. Write ONE ${options.tone || 'professional'}-toned post ` +
        `for ${options.platform || 'twitter'} based on the user's idea. Match that platform's typical length, style, ` +
        `and hashtag conventions. Return only the post text, with no preamble or explanation.`
};

/**
 * Builds the system prompt for a mode.
 * @throws {Error} on an unknown mode.
 */
export function buildSystemPrompt(mode, options = {}) {
    if (!isValidMode(mode)) {
        throw new Error(`Unknown mode: ${mode}`);
    }
    return SYSTEM_PROMPTS[mode](options || {});
}

/**
 * Validates a POST /api/complete body.
 * @returns {{ok:true, mode:string, prompt:string, options:object} |
 *           {ok:false, status:number, error:string}}
 */
export function validateCompletionRequest(body) {
    const { mode, prompt, options = {} } = body || {};
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return { ok: false, status: 400, error: 'A non-empty prompt is required.' };
    }
    if (!isValidMode(mode)) {
        return { ok: false, status: 400, error: `Unknown mode: ${mode}` };
    }
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        return { ok: false, status: 400, error: 'options must be an object.' };
    }
    return { ok: true, mode, prompt, options };
}
