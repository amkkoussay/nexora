// js/api.js

/**
 * AI API service.
 * Talks to our own backend (see /server), which holds the Qwen API key
 * and forwards requests to Qwen's OpenAI-compatible chat completions
 * endpoint. The frontend NEVER sees or stores the API key.
 *
 * When the backend has no key configured it answers from its demo
 * simulation instead and flags the reply with `demo: true`; that flag is
 * passed through so the UI can label the reply as a simulation.
 */
import { formatResponse } from './format.js';

const API_ENDPOINT = '/api/complete';
const REQUEST_TIMEOUT_MS = 30000;

/**
 * Requests a completion from the backend.
 * @param {string} mode - 'dev' | 'trader' | 'social'
 * @param {string} prompt - The user's input.
 * @param {object} options - Mode-specific options (language, platform, tone...).
 * @returns {Promise<{content: string, type: string, demo: boolean}>}
 */
export async function getCompletion(mode, prompt, options = {}) {
    if (!prompt || !prompt.trim()) {
        throw new Error('Prompt is empty.');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response;
    try {
        response = await fetch(API_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode, prompt, options }),
            signal: controller.signal
        });
    } catch (err) {
        if (err.name === 'AbortError') {
            throw new Error('The request took too long. Please try again.');
        }
        throw new Error('Could not reach the server. Is it running?');
    } finally {
        clearTimeout(timeoutId);
    }

    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Server error (${response.status})`);
    }

    const data = await response.json();
    return { ...formatResponse(mode, data.content || '', options), demo: data.demo === true };
}
