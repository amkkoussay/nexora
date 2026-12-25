// scripts/train-router.mjs
// Trains Nexora's local Naive Bayes prompt router and writes the shipped
// artefact server/router-model.json (with SHA-256 checksum).
//
// Pipeline (all deterministic — same corpus => byte-identical artefact):
//   1. Load the hand-authored labelled corpus data/router-corpus.jsonl.
//   2. Stratified split (seed 42): 60% train / 20% validation / 20% test.
//   3. Select the Laplace alpha and the injection block-threshold on the
//      VALIDATION split only (alpha by accuracy, threshold by injection
//      F1). The test split is never used for any selection.
//   4. Refit on train+validation with the chosen alpha; ship that model.
//   5. Report held-out TEST metrics for the shipped model and for the
//      naive keyword baseline (server/router.js) on the same test split.
//
// Run: npm run train:router   (eval/router-eval.mjs re-runs this pipeline
// in memory and asserts the artefact checksum reproduces exactly.)
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
    ROUTER_CLASSES, artefactChecksum, classificationMetrics, keywordBaselinePredict,
    predict, sha256Hex, stratifiedSplit, trainNaiveBayes
} from '../server/router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CORPUS_PATH = path.join(__dirname, '..', 'data', 'router-corpus.jsonl');
export const ARTEFACT_PATH = path.join(__dirname, '..', 'server', 'router-model.json');
export const SPLIT_SEED = 42;
const ALPHA_GRID = [0.05, 0.1, 0.25, 0.5, 1.0];

export function loadCorpus(corpusPath = CORPUS_PATH) {
    const raw = readFileSync(corpusPath, 'utf8');
    const examples = raw.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    const seen = new Set();
    for (const ex of examples) {
        if (!ROUTER_CLASSES.includes(ex.label)) throw new Error(`Bad label: ${ex.label}`);
        const key = `${ex.label}\n${ex.text.toLowerCase()}`;
        if (seen.has(key)) throw new Error(`Duplicate corpus example: ${ex.text}`);
        seen.add(key);
    }
    return { examples, corpusSha256: sha256Hex(raw) };
}

function injectionF1AtThreshold(model, examples, threshold) {
    let tp = 0, fp = 0, fn = 0;
    for (const ex of examples) {
        const blocked = predict(model, ex.text).posteriors.injection >= threshold;
        if (blocked && ex.label === 'injection') tp++;
        else if (blocked) fp++;
        else if (ex.label === 'injection') fn++;
    }
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    return {
        threshold, tp, fp, fn,
        precision: Math.round(precision * 10000) / 10000,
        recall: Math.round(recall * 10000) / 10000,
        f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0
    };
}

/** Full deterministic pipeline. Returns { artefact, report }. */
export function buildArtefact(examples, corpusSha256) {
    const { train, val, test } = stratifiedSplit(examples, { seed: SPLIT_SEED });

    // Alpha selection on validation accuracy (train-only model).
    let bestAlpha = ALPHA_GRID[0], bestValAccuracy = -1;
    const alphaScores = {};
    for (const alpha of ALPHA_GRID) {
        const m = trainNaiveBayes(train, { alpha });
        const acc = val.filter((ex) => predict(m, ex.text).label === ex.label).length / val.length;
        alphaScores[alpha] = Math.round(acc * 10000) / 10000;
        if (acc > bestValAccuracy) { bestValAccuracy = acc; bestAlpha = alpha; }
    }

    // Block-threshold selection on validation: maximize injection F1
    // subject to validation precision >= 0.85 — a guardrail that blocks
    // many legitimate prompts is worse than one that misses some attacks,
    // because the upstream model's own guardrails are the second layer.
    const trainModel = trainNaiveBayes(train, { alpha: bestAlpha });
    let bestThreshold = 0.5, bestF1 = -1;
    for (let t = 0.05; t <= 0.951; t += 0.05) {
        const r = injectionF1AtThreshold(trainModel, val, Math.round(t * 100) / 100);
        if (r.precision >= 0.85 && r.f1 > bestF1) {
            bestF1 = r.f1; bestThreshold = Math.round(t * 100) / 100;
        }
    }

    // Ship a model refit on train+validation; test stays untouched.
    const model = trainNaiveBayes([...train, ...val], { alpha: bestAlpha });
    const thresholds = { blockThreshold: bestThreshold, uncertainBelow: 0.5, mismatchAt: 0.8 };

    const testPairs = test.map((ex) => ({ actual: ex.label, predicted: predict(model, ex.text).label }));
    const baselinePairs = test.map((ex) => ({ actual: ex.label, predicted: keywordBaselinePredict(ex.text) }));
    const report = {
        corpusSize: examples.length,
        split: { train: train.length, val: val.length, test: test.length, seed: SPLIT_SEED },
        alphaScores,
        chosenAlpha: bestAlpha,
        chosenBlockThreshold: bestThreshold,
        test: classificationMetrics(testPairs),
        testInjectionAtThreshold: injectionF1AtThreshold(model, test, bestThreshold),
        baselineTest: classificationMetrics(baselinePairs),
        baselineInjection: null // filled below
    };
    // Baseline "blocking" = predicting the injection class at all.
    let btp = 0, bfp = 0, bfn = 0;
    for (const ex of test) {
        const blocked = keywordBaselinePredict(ex.text) === 'injection';
        if (blocked && ex.label === 'injection') btp++;
        else if (blocked) bfp++;
        else if (ex.label === 'injection') bfn++;
    }
    const bp = btp + bfp ? btp / (btp + bfp) : 0;
    const br = btp + bfn ? btp / (btp + bfn) : 0;
    report.baselineInjection = {
        tp: btp, fp: bfp, fn: bfn,
        precision: Math.round(bp * 10000) / 10000,
        recall: Math.round(br * 10000) / 10000,
        f1: bp + br ? Math.round(2 * bp * br / (bp + br) * 10000) / 10000 : 0
    };
    report.testInjectionAtThreshold.f1 =
        Math.round(report.testInjectionAtThreshold.f1 * 10000) / 10000;

    const artefact = {
        ...model,
        thresholds,
        metadata: {
            corpus: 'data/router-corpus.jsonl (hand-authored, EN+AR)',
            corpusSha256,
            corpusSize: examples.length,
            splitSeed: SPLIT_SEED,
            trainedOn: train.length + val.length,
            heldOutTestSize: test.length,
            alphaSelectedOnValidation: bestAlpha,
            blockThresholdSelectedOnValidation: bestThreshold
        }
    };
    artefact.checksum = artefactChecksum(artefact);
    return { artefact, report };
}

const isMain = process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const { examples, corpusSha256 } = loadCorpus();
    const { artefact, report } = buildArtefact(examples, corpusSha256);
    writeFileSync(ARTEFACT_PATH, JSON.stringify(artefact, null, 1) + '\n');
    console.log(`Wrote ${ARTEFACT_PATH}`);
    console.log(`checksum ${artefact.checksum}`);
    console.log(JSON.stringify(report, null, 1));
}
