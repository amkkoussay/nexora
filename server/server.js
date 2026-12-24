// server/server.js
// Backend proxy: holds the Qwen API key server-side and forwards chat
// requests. The frontend never sees the key.
//
// Without a key the server runs in DEMO SIMULATION mode (deterministic,
// clearly labelled fake replies — see server/demo.js) unless
// NEXORA_DEMO=0, in which case /api/complete answers an honest 503.
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig } from './config.js';
import { buildSystemPrompt, validateCompletionRequest, MODES } from './prompts.js';
import { demoCompletion } from './demo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Builds the Express app. `fetchImpl` is injectable so tests can stub the
 * upstream provider — no test ever needs a real key or network.
 */
export function createApp(config, fetchImpl = fetch) {
    const app = express();

    app.use(compression());
    // CORS is restricted to local development origins only. An open cors()
    // would let any website spend this server's paid Qwen API quota through
    // /api/complete. Same-origin browsers need no CORS at all (the frontend
    // is served by this same server); localhost ports stay open for dev.
    app.use(cors({
        origin: [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/]
    }));
    app.use(express.json({ limit: '200kb' }));

    // Basic abuse protection on the AI endpoint
    app.use('/api/', rateLimit({
        windowMs: config.rateLimit.windowMs,
        max: config.rateLimit.max
    }));

    app.get('/api/health', (req, res) => {
        res.json({
            ok: true,
            demo: config.demo,
            keyConfigured: Boolean(config.apiKey),
            model: config.demo ? null : config.modelName,
            modes: MODES
        });
    });

    app.post('/api/complete', async (req, res) => {
        const check = validateCompletionRequest(req.body);
        if (!check.ok) {
            return res.status(check.status).json({ error: check.error });
        }
        const { mode, prompt, options } = check;

        if (config.demo) {
            return res.json({ content: demoCompletion(mode, prompt, options), demo: true });
        }
        if (!config.apiKey) {
            return res.status(503).json({
                error: 'Server is missing QWEN_API_KEY and demo mode is disabled. ' +
                    'See server/.env.example, or unset NEXORA_DEMO to use the demo simulation.'
            });
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), config.upstreamTimeoutMs);
        try {
            const upstream = await fetchImpl(`${config.baseUrl}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${config.apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: config.modelName,
                    messages: [
                        { role: 'system', content: buildSystemPrompt(mode, options) },
                        { role: 'user', content: prompt.slice(0, config.maxPromptChars) }
                    ],
                    temperature: config.temperatureByMode[mode]
                }),
                signal: controller.signal
            });

            if (!upstream.ok) {
                const errText = await upstream.text();
                console.error('[Nexora] Qwen API error:', upstream.status, errText);
                return res.status(502).json({ error: 'The AI provider returned an error.' });
            }

            const data = await upstream.json();
            const content = data?.choices?.[0]?.message?.content || '';
            return res.json({ content, demo: false });
        } catch (err) {
            if (err.name === 'AbortError') {
                console.error('[Nexora] Qwen API timed out after', config.upstreamTimeoutMs, 'ms');
                return res.status(504).json({ error: 'The AI provider took too long to answer.' });
            }
            console.error('[Nexora] Completion error:', err);
            return res.status(502).json({ error: 'Could not reach the AI provider.' });
        } finally {
            clearTimeout(timeoutId);
        }
    });

    // Serve the static frontend from the project root (one level up from
    // /server). The server source, .git, tests, eval scripts and dotfiles
    // are refused outright (404, not a redirect that leaks their existence).
    app.use((req, res, next) => {
        let p;
        try {
            p = decodeURIComponent(req.path);
        } catch {
            return res.status(400).end();
        }
        if (p.startsWith('/.git') || p.startsWith('/server') ||
            p.startsWith('/tests') || p.startsWith('/eval') ||
            p.startsWith('/.') || p.endsWith('.log')) {
            return res.status(404).end();
        }
        next();
    });
    app.use(express.static(path.join(__dirname, '..'), { dotfiles: 'deny' }));

    return app;
}

// Only listen when run directly (`node server.js`), not when imported by tests.
const isMain = process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    dotenv.config({ path: path.join(__dirname, '.env') });
    const config = loadConfig();
    if (config.demo) {
        console.warn('[Nexora] DEMO SIMULATION mode: replies are deterministic templates, ' +
            'no AI model is called. Set QWEN_API_KEY in server/.env for real answers.');
    } else if (!config.apiKey) {
        console.warn('[Nexora] WARNING: QWEN_API_KEY is not set and demo mode is disabled — ' +
            '/api/complete will return 503 until the key is configured.');
    }
    createApp(config).listen(config.port, () => {
        console.log(`Nexora server running at http://localhost:${config.port}`);
    });
}
