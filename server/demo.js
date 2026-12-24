// server/demo.js
// Demo simulation replies.
//
// These are DETERMINISTIC, hand-written templates — no AI model is called,
// no network request is made, and every reply says so in its first line so
// it can never be mistaken for a real model answer. The point is only to
// let someone run and click through the app before configuring a real
// QWEN_API_KEY (see README, "Demo mode").

export const DEMO_LABEL = '[Demo simulation — no AI model was called]';

const MODE_LINES = {
    dev: (options) =>
        `In real mode, Nexora would send your question to the configured model ` +
        `with a senior-engineer system prompt (preferred language: ${options.language || 'javascript'}).`,
    trader: () =>
        `In real mode, Nexora would send your trade idea to the configured model ` +
        `for a bias check and a rough risk/reward read. This demo gives no market view, ` +
        `and this is not financial advice.`,
    social: (options) =>
        `In real mode, Nexora would draft one ${options.tone || 'professional'}-toned ` +
        `${options.platform || 'twitter'} post from your idea. This demo writes no post for you.`
};

/**
 * Builds the simulated reply for a request. Pure and deterministic:
 * same input, same output.
 */
export function demoCompletion(mode, prompt, options = {}) {
    const modeLine = (MODE_LINES[mode] || MODE_LINES.dev)(options || {});
    const echo = String(prompt).trim().slice(0, 280);
    return [
        DEMO_LABEL,
        '',
        modeLine,
        '',
        `You asked (${mode} mode): "${echo}"`,
        '',
        'To get real answers, set QWEN_API_KEY in server/.env ' +
        '(copy server/.env.example) and restart the server.'
    ].join('\n');
}
