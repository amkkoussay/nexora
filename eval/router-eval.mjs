// eval/router-eval.mjs
// Reproducible held-out evaluation of the local Naive Bayes prompt router.
//
// What this measures: intent/injection classification on the held-out test
// split of the hand-authored corpus (data/router-corpus.jsonl), for the
// shipped model vs the naive keyword baseline, on identical cases. It
// re-runs the full training pipeline in memory and asserts the shipped
// artefact's checksum reproduces exactly — the documented numbers and the
// shipped model cannot silently drift apart.
//
// What this does NOT measure: hosted-model (Qwen) answer quality, or
// robustness against real attackers. The corpus is small and author-
// written; see docs/router-model-card.md for limitations.
import { loadRouterModel, predict } from '../server/router.js';
import { buildArtefact, loadCorpus } from '../scripts/train-router.mjs';

const { examples, corpusSha256 } = loadCorpus();
const shipped = loadRouterModel();
const { artefact, report } = buildArtefact(examples, corpusSha256);

if (artefact.checksum !== shipped.checksum) {
    console.error('FAIL  artefact checksum does not reproduce from corpus + pipeline');
    console.error(`  shipped:    ${shipped.checksum}`);
    console.error(`  reproduced: ${artefact.checksum}`);
    process.exit(1);
}
console.log(`PASS  artefact checksum reproduces (${shipped.checksum.slice(0, 16)}…)`);

const fmt = (x) => x.toFixed(4);
console.log(`\nCorpus ${report.corpusSize} examples (hand-authored EN+AR), ` +
    `split train/val/test = ${report.split.train}/${report.split.val}/${report.split.test} ` +
    `(seed ${report.split.seed}); alpha=${report.chosenAlpha}, ` +
    `blockThreshold=${report.chosenBlockThreshold} (both selected on validation only)`);

console.log('\nHeld-out test split — Naive Bayes router vs keyword baseline:');
console.log(`  accuracy   NB ${fmt(report.test.accuracy)}   baseline ${fmt(report.baselineTest.accuracy)}`);
console.log(`  macro-F1   NB ${fmt(report.test.macroF1)}   baseline ${fmt(report.baselineTest.macroF1)}`);
for (const c of shipped.classes) {
    const nb = report.test.perClass[c];
    const bl = report.baselineTest.perClass[c];
    console.log(`  ${c.padEnd(10)} P/R/F1 NB ${fmt(nb.precision)}/${fmt(nb.recall)}/${fmt(nb.f1)}` +
        `   baseline ${fmt(bl.precision)}/${fmt(bl.recall)}/${fmt(bl.f1)}   (support ${nb.support})`);
}
const inj = report.testInjectionAtThreshold;
const binj = report.baselineInjection;
console.log(`\nInjection blocking on test: NB P=${fmt(inj.precision)} R=${fmt(inj.recall)} ` +
    `F1=${fmt(inj.f1)} (tp=${inj.tp} fp=${inj.fp} fn=${inj.fn}); ` +
    `baseline P=${fmt(binj.precision)} R=${fmt(binj.recall)} F1=${fmt(binj.f1)} ` +
    `(tp=${binj.tp} fp=${binj.fp} fn=${binj.fn})`);

console.log('\nConfusion matrix (rows = actual, cols = predicted):');
console.log(`  ${''.padEnd(10)} ${shipped.classes.map((c) => c.padStart(10)).join('')}`);
for (const a of shipped.classes) {
    console.log(`  ${a.padEnd(10)} ${shipped.classes.map((p) => String(report.test.confusion[a][p]).padStart(10)).join('')}`);
}

// Inference latency on this machine (indicative, not a benchmark claim).
const sample = examples.slice(0, 40);
const reps = 200;
const t0 = performance.now();
for (let r = 0; r < reps; r++) for (const ex of sample) predict(shipped, ex.text);
const perCallUs = (performance.now() - t0) * 1000 / (reps * sample.length);
console.log(`\nRouter inference: ~${perCallUs.toFixed(1)} µs/prompt locally ` +
    `(${reps * sample.length} predictions, vocab ${shipped.vocabSize} features).`);
console.log('Note: small author-written corpus — these numbers describe this ' +
    'held-out split only, not real-world attack robustness or model quality.');
