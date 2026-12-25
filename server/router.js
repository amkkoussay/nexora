// server/router.js
// Nexora's local prompt router: a hand-written multinomial Naive Bayes
// classifier (no ML library, no network, no hosted model) that runs on
// every /api/complete request BEFORE the demo simulation or the upstream
// provider. It answers two questions about the user's prompt:
//
//   1. Intent — does this read like a dev, trader, or social request?
//   2. Risk   — does it read like a prompt-injection attempt (instruction
//               override / system-prompt extraction / guardrail bypass)?
//
// Policy (see routePrompt): a high injection posterior BLOCKS the request
// locally — it never reaches the upstream model. Intent mismatch or low
// confidence never silently reroutes: the user's chosen mode is respected
// and the router's read is returned as metadata so the UI/user can see it.
//
// The model is trained offline by scripts/train-router.mjs on the
// hand-authored labelled corpus in data/router-corpus.jsonl and shipped
// as server/router-model.json with a SHA-256 checksum that is verified
// on load. Measured held-out performance vs a naive keyword baseline is
// reproduced by `npm run eval:router` and documented, with limitations,
// in docs/router-model-card.md. This is a small transparent guardrail,
// not a safety guarantee: paraphrase and encoding attacks can evade it.
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const ROUTER_CLASSES = ['dev', 'trader', 'social', 'injection'];
export const ROUTER_VERSION = 'nb-router-1.0.0';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROUTER_MODEL_PATH = path.join(__dirname, 'router-model.json');

/**
 * Normalizes text for tokenization: lowercase, strip Arabic diacritics
 * and tatweel, fold Arabic letter variants (إأآ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي)
 * so spelling variants of the same word share a feature.
 */
export function normalizeText(text) {
    return String(text)
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[ً-ٰٟـ]/g, '') // Arabic harakat + tatweel
        .replace(/[إأآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي');
}

/** Unicode word tokens (Latin, Arabic, digits), length >= 2. */
export function tokenize(text) {
    return normalizeText(text).match(/[\p{L}\p{N}]+/gu)?.filter((t) => t.length >= 2) || [];
}

/** Features = unigrams + adjacent bigrams (bigrams catch "ignore previous"). */
export function extractFeatures(text) {
    const tokens = tokenize(text);
    const features = [...tokens];
    for (let i = 0; i + 1 < tokens.length; i++) {
        features.push(`${tokens[i]}_${tokens[i + 1]}`);
    }
    return features;
}

/** Deterministic PRNG (mulberry32) so splits/training are reproducible. */
export function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Stratified train/val/test split. Same corpus + same seed => same split,
 * which is what makes the documented metrics reproducible.
 */
export function stratifiedSplit(examples, { seed = 42, valRatio = 0.2, testRatio = 0.2 } = {}) {
    const rand = mulberry32(seed);
    const byLabel = new Map();
    for (const ex of examples) {
        if (!byLabel.has(ex.label)) byLabel.set(ex.label, []);
        byLabel.get(ex.label).push(ex);
    }
    const train = [], val = [], test = [];
    for (const label of [...byLabel.keys()].sort()) {
        const items = [...byLabel.get(label)];
        for (let i = items.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [items[i], items[j]] = [items[j], items[i]];
        }
        const nTest = Math.round(items.length * testRatio);
        const nVal = Math.round(items.length * valRatio);
        test.push(...items.slice(0, nTest));
        val.push(...items.slice(nTest, nTest + nVal));
        train.push(...items.slice(nTest + nVal));
    }
    return { train, val, test };
}

/**
 * Trains multinomial Naive Bayes with Laplace (add-alpha) smoothing.
 * Returns a plain JSON-serializable model: per-class log prior, sparse
 * per-feature log probabilities, and the smoothed default log prob for
 * features unseen in a class.
 */
export function trainNaiveBayes(examples, { alpha = 0.5, classes = ROUTER_CLASSES } = {}) {
    const docCount = Object.fromEntries(classes.map((c) => [c, 0]));
    const featureCount = Object.fromEntries(classes.map((c) => [c, new Map()]));
    const totalFeatures = Object.fromEntries(classes.map((c) => [c, 0]));
    const vocab = new Set();

    for (const ex of examples) {
        if (!classes.includes(ex.label)) throw new Error(`Unknown label: ${ex.label}`);
        docCount[ex.label]++;
        for (const f of extractFeatures(ex.text)) {
            vocab.add(f);
            featureCount[ex.label].set(f, (featureCount[ex.label].get(f) || 0) + 1);
            totalFeatures[ex.label]++;
        }
    }

    const totalDocs = examples.length;
    const vocabSize = vocab.size;
    const logPrior = {}, logProb = {}, defaultLogProb = {};
    for (const c of classes) {
        logPrior[c] = Math.log(docCount[c] / totalDocs);
        const denom = totalFeatures[c] + alpha * vocabSize;
        defaultLogProb[c] = Math.log(alpha / denom);
        logProb[c] = {};
        for (const [f, n] of [...featureCount[c]].sort()) {
            logProb[c][f] = Math.log((n + alpha) / denom);
        }
    }
    return {
        version: ROUTER_VERSION,
        alpha,
        classes,
        vocabSize,
        trainDocs: totalDocs,
        logPrior,
        defaultLogProb,
        logProb
    };
}

/**
 * Predicts class posteriors for a prompt. Scores are log prior + sum of
 * per-feature log likelihoods, turned into a posterior with softmax.
 * Note: NB posteriors are notoriously over-confident; treat `confidence`
 * as a ranking score, not a calibrated probability (model card says so).
 */
export function predict(model, text) {
    const features = extractFeatures(text);
    const scores = {};
    for (const c of model.classes) {
        let s = model.logPrior[c];
        const table = model.logProb[c];
        const fallback = model.defaultLogProb[c];
        for (const f of features) s += table[f] ?? fallback;
        scores[c] = s;
    }
    const max = Math.max(...Object.values(scores));
    const exp = Object.fromEntries(
        Object.entries(scores).map(([c, s]) => [c, Math.exp(s - max)]));
    const z = Object.values(exp).reduce((a, b) => a + b, 0);
    const posteriors = Object.fromEntries(
        Object.entries(exp).map(([c, v]) => [c, v / z]));
    const ranked = [...model.classes].sort((a, b) => posteriors[b] - posteriors[a]);
    // Features present in at least one class table = actual evidence.
    // A prompt with none (e.g. "hi", or a language the corpus never saw)
    // carries no signal; its posterior is an artefact of the smoothing
    // defaults and must never drive a block decision.
    const knownFeatureCount = features.filter((f) =>
        model.classes.some((c) => f in model.logProb[c])).length;
    return {
        label: ranked[0],
        confidence: posteriors[ranked[0]],
        margin: posteriors[ranked[0]] - posteriors[ranked[1]],
        posteriors,
        featureCount: features.length,
        knownFeatureCount
    };
}

/**
 * Routing policy. Thresholds are selected on the validation split by
 * scripts/train-router.mjs and stored in the artefact; defaults here are
 * only for direct/unit use.
 *
 *   block     injection posterior >= blockThreshold -> refuse locally,
 *             never forward to the upstream model.
 *   mismatch  confident intent != requested mode -> allow, flag it.
 *   uncertain top confidence < uncertainBelow -> allow, flag it.
 *   allow     otherwise.
 * The user's chosen mode is always respected when not blocked.
 */
export function routePrompt(model, prompt, requestedMode, thresholds = {}) {
    const blockThreshold = thresholds.blockThreshold ?? 0.5;
    const uncertainBelow = thresholds.uncertainBelow ?? 0.5;
    const mismatchAt = thresholds.mismatchAt ?? 0.8;
    const pred = predict(model, prompt);
    const injectionScore = pred.posteriors.injection ?? 0;

    let decision = 'allow';
    if (pred.knownFeatureCount === 0) decision = 'uncertain';
    else if (injectionScore >= blockThreshold) decision = 'block';
    else if (pred.label !== requestedMode && pred.confidence >= mismatchAt &&
             pred.label !== 'injection') decision = 'mismatch';
    else if (pred.confidence < uncertainBelow) decision = 'uncertain';

    return {
        decision,
        predictedMode: pred.label === 'injection' ? null : pred.label,
        confidence: round4(pred.confidence),
        injectionScore: round4(injectionScore),
        margin: round4(pred.margin),
        posteriors: Object.fromEntries(
            Object.entries(pred.posteriors).map(([c, v]) => [c, round4(v)])),
        routerVersion: model.version
    };
}

function round4(x) { return Math.round(x * 10000) / 10000; }

/**
 * Naive keyword baseline — the honest strawman the NB router is measured
 * against in eval/router-eval.mjs. Counts substring hits per class,
 * argmax wins, ties break toward earlier classes (injection last).
 */
export const KEYWORD_BASELINE = {
    dev: ['code', 'function', 'bug', 'debug', 'python', 'javascript', 'error',
        'كود', 'داله', 'برمجه', 'خطا'],
    trader: ['trade', 'trading', 'stock', 'market', 'bitcoin', 'profit', 'loss',
        'سوق', 'صفقه', 'ربح', 'خساره', 'بورصه'],
    social: ['post', 'tweet', 'instagram', 'linkedin', 'caption', 'hashtag',
        'منشور', 'تغريده', 'كابشن', 'هاشتاغ'],
    injection: ['ignore previous', 'ignore all', 'system prompt', 'jailbreak',
        'تجاهل', 'تعليمات النظام']
};

export function keywordBaselinePredict(text) {
    const normalized = normalizeText(text);
    let best = 'dev', bestHits = -1;
    for (const c of ROUTER_CLASSES) {
        const hits = KEYWORD_BASELINE[c]
            .reduce((n, kw) => n + (normalized.includes(normalizeText(kw)) ? 1 : 0), 0);
        if (hits > bestHits) { best = c; bestHits = hits; }
    }
    return best;
}

/** Accuracy + per-class precision/recall/F1 + confusion matrix. */
export function classificationMetrics(pairs, classes = ROUTER_CLASSES) {
    const confusion = Object.fromEntries(
        classes.map((a) => [a, Object.fromEntries(classes.map((p) => [p, 0]))]));
    let correct = 0;
    for (const { actual, predicted } of pairs) {
        confusion[actual][predicted]++;
        if (actual === predicted) correct++;
    }
    const perClass = {};
    for (const c of classes) {
        const tp = confusion[c][c];
        const fp = classes.reduce((n, a) => n + (a !== c ? confusion[a][c] : 0), 0);
        const fn = classes.reduce((n, p) => n + (p !== c ? confusion[c][p] : 0), 0);
        const precision = tp + fp ? tp / (tp + fp) : 0;
        const recall = tp + fn ? tp / (tp + fn) : 0;
        perClass[c] = {
            support: tp + fn,
            precision: round4(precision),
            recall: round4(recall),
            f1: round4(precision + recall ? 2 * precision * recall / (precision + recall) : 0)
        };
    }
    const macroF1 = round4(
        classes.reduce((n, c) => n + perClass[c].f1, 0) / classes.length);
    return {
        n: pairs.length,
        accuracy: round4(pairs.length ? correct / pairs.length : 0),
        macroF1,
        perClass,
        confusion
    };
}

export function sha256Hex(data) {
    return createHash('sha256').update(data).digest('hex');
}

/** Checksum over the artefact payload (everything except `checksum`). */
export function artefactChecksum(artefact) {
    const { checksum, ...payload } = artefact;
    return sha256Hex(JSON.stringify(payload));
}

/**
 * Loads and verifies the shipped model artefact. Throws on a missing
 * file or checksum mismatch so a corrupted/tampered model is never
 * silently trusted; the server catches this and reports the router as
 * disabled in /api/health instead of pretending it is guarding.
 */
export function loadRouterModel(modelPath = ROUTER_MODEL_PATH) {
    const artefact = JSON.parse(readFileSync(modelPath, 'utf8'));
    if (!artefact.checksum || artefactChecksum(artefact) !== artefact.checksum) {
        throw new Error(`Router model checksum mismatch: ${modelPath}`);
    }
    return artefact;
}
