// server/config.js
// Run configuration: params.json (repo root) holds the defaults,
// environment variables override them. The API key comes from the
// environment ONLY — it is never read from params.json.
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MODES } from './prompts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PARAMS_PATH = path.join(__dirname, '..', 'params.json');

export function readParams(paramsPath = PARAMS_PATH) {
    return JSON.parse(readFileSync(paramsPath, 'utf8'));
}

function fail(message) {
    throw new Error(`Invalid Nexora configuration: ${message}`);
}

/**
 * Merges params + env into a validated config object.
 * Pure given its inputs, so tests can drive every branch.
 *
 * Demo resolution:
 *   NEXORA_DEMO=1  -> demo simulation always (even with a key)
 *   NEXORA_DEMO=0  -> demo never; missing key is an honest 503
 *   unset          -> demo only when no key is configured and
 *                     params.demo.enabledWhenNoKey is true
 */
export function loadConfig(env = process.env, params = readParams()) {
    const model = params.model || {};
    const rateLimit = params.rateLimit || {};
    const demoParams = params.demo || {};

    const port = Number(env.PORT || params.port || 3001);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
        fail(`port must be an integer in 0..65535 (0 = OS-assigned, for tests), got ${env.PORT || params.port}`);
    }

    const temperatureByMode = {};
    for (const mode of MODES) {
        const t = model.temperatureByMode?.[mode] ?? 0.7;
        if (typeof t !== 'number' || t < 0 || t > 2) {
            fail(`temperatureByMode.${mode} must be a number in 0..2, got ${t}`);
        }
        temperatureByMode[mode] = t;
    }

    const maxPromptChars = model.maxPromptChars ?? 6000;
    if (!Number.isInteger(maxPromptChars) || maxPromptChars < 1) {
        fail(`maxPromptChars must be a positive integer, got ${maxPromptChars}`);
    }
    const upstreamTimeoutMs = model.upstreamTimeoutMs ?? 60000;
    if (!Number.isInteger(upstreamTimeoutMs) || upstreamTimeoutMs < 1) {
        fail(`upstreamTimeoutMs must be a positive integer, got ${upstreamTimeoutMs}`);
    }
    const rateWindowMs = rateLimit.windowMs ?? 60000;
    const rateMax = rateLimit.max ?? 20;
    if (!Number.isInteger(rateWindowMs) || rateWindowMs < 1 ||
        !Number.isInteger(rateMax) || rateMax < 1) {
        fail('rateLimit.windowMs and rateLimit.max must be positive integers');
    }

    const apiKey = env.QWEN_API_KEY || '';
    let demo;
    if (env.NEXORA_DEMO === '1') demo = true;
    else if (env.NEXORA_DEMO === '0') demo = false;
    else demo = !apiKey && demoParams.enabledWhenNoKey !== false;

    return {
        port,
        apiKey,
        demo,
        baseUrl: env.QWEN_BASE_URL || model.baseUrl ||
            'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
        modelName: env.QWEN_MODEL || model.name || 'qwen3.7-plus',
        temperatureByMode,
        maxPromptChars,
        upstreamTimeoutMs,
        rateLimit: { windowMs: rateWindowMs, max: rateMax }
    };
}
