// eval/run-eval.mjs
// Local contract evaluation — read this before quoting any number from it.
//
// What this measures: that each mode's system prompt still contains its
// required instructions/guardrails, that demo replies always label
// themselves as simulations, and that request validation accepts/rejects
// what it should. Cases live in eval/cases.json.
//
// What this does NOT measure: model answer quality. No model is called,
// no API key is used, and a 100% pass here says nothing about how good
// Qwen's answers are. Model quality would need a key, a judged dataset,
// and human/LLM grading — none of which this archived experiment has.
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildSystemPrompt, validateCompletionRequest } from '../server/prompts.js';
import { demoCompletion } from '../server/demo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

let passed = 0;
const failures = [];

for (const c of cases) {
    let ok = false;
    let detail = '';
    try {
        if (c.kind === 'prompt') {
            const out = buildSystemPrompt(c.mode, c.options || {});
            const missing = c.mustContain.filter((s) => !out.includes(s));
            ok = missing.length === 0;
            detail = missing.length ? `missing: ${missing.join(' | ')}` : '';
        } else if (c.kind === 'demo') {
            const out = demoCompletion(c.mode, c.prompt, c.options || {});
            const missing = c.mustContain.filter((s) => !out.includes(s));
            ok = missing.length === 0;
            detail = missing.length ? `missing: ${missing.join(' | ')}` : '';
        } else if (c.kind === 'validation') {
            const r = validateCompletionRequest(c.body);
            ok = r.ok === c.expectOk;
            detail = ok ? '' : `expected ok=${c.expectOk}, got ok=${r.ok}`;
        } else {
            detail = `unknown case kind: ${c.kind}`;
        }
    } catch (err) {
        detail = err.message;
    }
    if (ok) passed++;
    else failures.push(`${c.id}: ${detail}`);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.id}${detail ? ` — ${detail}` : ''}`);
}

console.log(`\n${passed}/${cases.length} local contract checks passed.`);
console.log('Note: contract checks only — no model was called, this is not a model-quality score.');
if (failures.length) process.exit(1);
