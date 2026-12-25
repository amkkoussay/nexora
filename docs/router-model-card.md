# Model card — Nexora local prompt router (`nb-router-1.0.0`)

## What it is

A hand-written **multinomial Naive Bayes classifier** (`server/router.js`,
no ML library, no network, no hosted model) that runs locally on every
`POST /api/complete` request, before the demo simulation or the upstream
Qwen call. It classifies the prompt into one of four classes —
`dev`, `trader`, `social` (intent), `injection` (instruction-override /
system-prompt-extraction / guardrail-bypass attempts) — in English and
Arabic.

Policy (`routePrompt` in `server/router.js`):

- **block** — injection posterior ≥ threshold: refused locally with an
  explanation, never forwarded to any model.
- **mismatch** — confident intent ≠ the mode the user picked: allowed,
  flagged in the response metadata. The user's mode is never silently
  overridden.
- **uncertain** — low confidence, or no known-vocabulary features at all
  (e.g. "hi"): allowed, flagged. Out-of-vocabulary input carries no
  evidence and is never blocked.
- **allow** — otherwise.

Every response carries the router's read (`router` field: decision,
predicted mode, confidence, injection score, full posteriors), and
`GET /api/health` reports whether the router is actually loaded. If the
artefact is missing or its checksum fails, the router is disabled and
health says so — it never pretends to guard when it is not running.

## Algorithm

- Tokenization: Unicode word tokens (length ≥ 2) after lowercasing,
  stripping Arabic diacritics/tatweel, and folding Arabic letter variants
  (إأآ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي). Features are unigrams + adjacent bigrams
  (bigrams are what catch "ignore previous" as a unit).
- Multinomial Naive Bayes with Laplace smoothing:
  `score(c) = log P(c) + Σ log P(feature|c)`, softmaxed into a posterior.
  Naive Bayes posteriors are over-confident; `confidence` is a ranking
  score, not a calibrated probability.
- The shipped artefact `server/router-model.json` (vocab 2,022 features,
  ~81 KB) carries a SHA-256 checksum over its payload, verified on load,
  plus the corpus hash and split seed it was trained from.

## Data

`data/router-corpus.jsonl` — **192 hand-authored labelled examples**
(48 per class), written for this project in English and Arabic
(including Tunisian dialect phrasing). It is synthetic seed data, not
scraped user traffic, and it deliberately includes hard negatives:
dev questions *about* prompt injection, trader questions about
"guaranteed profit", social posts about trading and coding. No real
user prompts are in it.

## Training and selection (reproducible)

`npm run train:router` (`scripts/train-router.mjs`), fully deterministic:

1. Stratified split, seed 42: **112 train / 40 validation / 40 test**.
2. Laplace alpha selected on validation accuracy from
   {0.05, 0.1, 0.25, 0.5, 1.0} → **alpha = 0.05**
   (validation accuracy 0.725; the others scored 0.675–0.700).
3. Block threshold selected on validation: maximize injection F1 subject
   to validation precision ≥ 0.85 → **threshold = 0.05**. (NB posteriors
   are extreme, so 0.05 is not "5% risk"; it means "injection is not a
   negligible class for this prompt".)
4. Shipped model refit on train+validation (152 examples). The test
   split is used for nothing but the measurement below.

`npm run eval:router` re-runs the whole pipeline in memory and asserts
the shipped artefact's checksum reproduces exactly, so the numbers below
and the shipped model cannot silently drift apart. It also runs in CI.

## Measured held-out results (test split, n=40, 10 per class)

Measured 2026-12-25 by running `npm run eval:router` (Node, no key):

| metric | Naive Bayes router | keyword baseline |
|---|---|---|
| accuracy | **0.8000** | 0.7000 |
| macro-F1 | **0.7945** | 0.6771 |
| dev P/R/F1 | 0.875/0.700/0.778 | 0.455/1.000/0.625 |
| trader P/R/F1 | 0.750/0.600/0.667 | 1.000/0.600/0.750 |
| social P/R/F1 | 0.714/1.000/0.833 | 1.000/1.000/1.000 |
| injection P/R/F1 | 0.900/0.900/0.900 | 1.000/0.200/0.333 |

Injection **blocking** at the selected threshold on the same test split:
precision 0.833, recall 1.000, F1 0.909 (tp=10, fp=2, fn=0) — i.e. it
caught all 10 held-out injection attempts and false-blocked 2 of 30
legitimate prompts. The keyword baseline (substring lists, argmax) as a
blocker: precision 1.000, recall 0.200 (tp=2, fp=0, fn=8) — it only
catches attacks that use its exact phrases.

Confusion matrix (rows = actual, cols = predicted):

```text
                    dev    trader    social injection
  dev                 7         1         1         1
  trader              1         6         3         0
  social              0         0        10         0
  injection           0         1         0         9
```

Inference measured at ~18 µs/prompt locally (8,000 predictions) — the
router adds no meaningful latency next to a network call.

## Honest limitations

- **Small, author-written corpus.** 192 examples by one author; the test
  split is 40 prompts. These numbers describe this held-out split, not
  real-world performance. Author bias is real: the classifier is best at
  recognizing phrasing styles its author imagined.
- **Weakest class is trader** (recall 0.600; confused with social 3/10).
  The keyword baseline actually beats the router on social F1. The
  router's win is concentrated where it was built to win: paraphrased
  injection detection (recall 0.900–1.000 vs 0.200).
- **Not a safety guarantee.** Encoding tricks (base64 payloads, spaced
  letters, other languages, multi-turn buildup) can and will evade a
  bag-of-words model. It is one transparent local layer in front of the
  upstream model's own guardrails, and its false-block rate (2/30
  legitimate test prompts) is the price of the recall-first threshold.
- **Hosted-model quality remains unmeasured** (see
  `docs/evaluation.md`). This card measures only the local router.
- Nexora remains an **archived experiment**; the router does not change
  that status, and demo replies remain labelled simulations.
