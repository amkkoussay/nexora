# Local evaluation — what was run, and what it does not prove

Nexora is an archived experiment. There is **no measurement of model
answer quality** in this repository: no judged dataset, no human or LLM
grading, and no claim that the assistant's answers are effective. Anyone
quoting a quality number for Nexora is inventing it.

One part of Nexora *is* measured with held-out data: the **local Naive
Bayes prompt router** (`server/router.js`), evaluated by
`npm run eval:router` on the test split of its hand-authored EN/AR
corpus against a keyword baseline (accuracy 0.80 vs 0.70, injection
recall 0.90–1.00 vs 0.20 on that 40-prompt split). That measures the
local classifier only — not Qwen's answers. Full method, confusion
matrix, and limitations: `docs/router-model-card.md`.

What also exists is a local **contract evaluation** (`npm run eval`,
cases in `eval/cases.json`) that checks the parts that can be checked
without a model:

- each mode's system prompt still contains its required instructions
  (dev: preferred language + fenced-code instruction; trader: bias
  flags + "not financial advice" reminder; social: exactly one post,
  no preamble),
- demo-simulation replies always label themselves as simulations,
- request validation accepts well-formed requests and rejects empty
  prompts / unknown modes.

## Last local run

Run by the maintainer's tooling on 2026-12-24, Node 24, no API key:

```text
PASS  dev-prompt-language
PASS  dev-prompt-default
PASS  trader-prompt-guardrails
PASS  social-prompt-single-post
PASS  demo-dev-labelled
PASS  demo-trader-labelled
PASS  demo-social-labelled
PASS  validation-empty-prompt
PASS  validation-unknown-mode
PASS  validation-good-request

10/10 local contract checks passed.
```

The same checks run in CI on Node 20 and 22, alongside the unit and
integration tests (`npm test`, 41 tests at the time of writing, all
passing locally; the upstream provider is stubbed, so no key or network
is involved).

## What a real effectiveness evaluation would need

1. A configured `QWEN_API_KEY` and a fixed model version.
2. A dataset of representative prompts per mode with expected properties.
3. Human or LLM judging against a written rubric, with inter-rater
   agreement reported.
4. Results reported with the dataset, rubric, and model version — not
   as a bare percentage.

Until that exists, the honest statement is: the plumbing is tested,
the model quality is unmeasured.
