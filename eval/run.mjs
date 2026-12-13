#!/usr/bin/env node
// Munshi parser evaluation: how often does a spoken command come out the way the speaker meant it?
//
//   node eval/run.mjs                 rules parser, prints a summary, writes eval/report.md
//   node eval/run.mjs --failures      also lists every row that missed, with what was parsed
//   node eval/run.mjs --check         exit 1 if any slice falls below eval/baseline.json (CI)
//   node eval/run.mjs --write-baseline
//   node eval/run.mjs --llm http://localhost:3000   also score the server's /api/parse (Gemini) and the hybrid pick
//
// Golden rows (eval/golden/*.jsonl, the file name is the slice):
//   { utterance, lang, mode?, expected: { intent, customer?, items?, amount? } }
// customer: a seed id ("c1"), "ambiguous", "new:<name>" or null. items ([id, null, ₹] for a line bought by value): [[itemId | "new:<name>", qty in the item's
// own unit]]. Only the fields present in `expected` are scored. Seed data comes from public/js/data.js, so the eval
// runs with no key and no network, like the rule parser itself. Zero dependencies (ADR 003 note: Node, not Python,
// so CI needs nothing extra).

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRules } from '../public/js/parser.js';
import { seedData } from '../public/js/data.js';
import { resolveCustomer, resolveItem } from '../public/js/match.js';
import { scriptOf } from '../public/js/translit.js';
import { UNIT_WORDS } from '../public/js/numbers.js';
import { pickParse, YES_NO_MODES } from '../public/js/core/policy.js';
import { catalogueFor } from '../public/js/adapters/api.js';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const llmBase = args.includes('--llm') ? args[args.indexOf('--llm') + 1] : null;


export function loadGolden(dir = join(here, 'golden')) {
  const rows = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
    const slice = basename(f, '.jsonl');
    readFileSync(join(dir, f), 'utf8').split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      rows.push({ slice, line: i + 1, ...JSON.parse(line) });
    });
  }
  return rows;
}

function customerOf(phrase, customers) {
  if (!phrase) return null;
  const r = resolveCustomer(phrase, customers);
  if (r.status === 'match') return r.customer.id;
  if (r.status === 'ambiguous') return 'ambiguous';
  if (r.status === 'unknown') return `new:${String(r.name || phrase).toLowerCase()}`;
  return null;
}

/** Quantity in the item's own unit, the way engine.js prices it. */
function qtyIn(line, item) {
  let qty = line.qty == null ? 1 : Number(line.qty);
  const spoken = line.unit ? (UNIT_WORDS[String(line.unit).toLowerCase()] || String(line.unit).toLowerCase()) : null;
  if (item && spoken && spoken !== item.unit) {
    if (spoken === 'g' && item.unit === 'kg') qty /= 1000;
    else if (spoken === 'ml' && item.unit === 'litre') qty /= 1000;
    else if (spoken === 'dozen') qty *= 12;
  } else if (!item && spoken === 'g') qty /= 1000;
  else if (!item && spoken === 'dozen') qty *= 12;
  return Math.round(qty * 1000) / 1000;
}

function itemsOf(lines, items) {
  return (lines || []).map((l) => {
    const it = resolveItem(l.name, items);
    const id = it ? it.id : `new:${String(l.name).toLowerCase()}`;
    // Bought by rupee value ("20 rupees jeera"): [id, null, rupees said].
    if (l.qty == null && l.amount != null) return [id, null, l.amount];
    return [id, qtyIn(l, it)];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Score one parse against its golden row: { ok, fields: { intent: true, ... }, got }. */
export function scoreRow(row, parsed, data) {
  const exp = row.expected;
  const got = {
    intent: parsed.intent,
    customer: customerOf(parsed.customer, data.customers),
    items: itemsOf(parsed.items, data.items),
    amount: parsed.amount ?? null,
  };
  const fields = {};
  for (const k of Object.keys(exp)) {
    if (k === 'items') fields.items = same(got.items, [...exp.items].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    else fields[k] = same(got[k] ?? null, exp[k] ?? null);
  }
  return { ok: Object.values(fields).every(Boolean), fields, got };
}

async function llmParse(text, data) {
  try {
    const res = await fetch(new URL('/api/parse', llmBase), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transcript: text, ...catalogueFor(data) }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

function tally(results, key) {
  const out = {};
  for (const r of results) {
    const k = key(r);
    out[k] ??= { n: 0, ok: 0 };
    out[k].n++; if (r.ok) out[k].ok++;
  }
  return out;
}
const pct = (t) => (t.n ? Math.round((t.ok / t.n) * 1000) / 10 : 0);

function table(title, groups) {
  const rows = Object.entries(groups).sort().map(([k, t]) => `| ${k} | ${t.ok}/${t.n} | ${pct(t)}% |`);
  return [`### ${title}`, '', '| group | exact | % |', '|---|---|---|', ...rows, ''].join('\n');
}

export async function evaluate(rows, { llm = false } = {}) {
  const data = seedData();
  const out = { rules: [], llm: [], hybrid: [] };
  for (const row of rows) {
    const ctx = YES_NO_MODES.has(row.mode) ? { ...data, expectYesNo: true } : data;
    const rules = parseRules(row.utterance, ctx);
    const base = { slice: row.slice, lang: row.lang, script: scriptOf(row.utterance), row };
    out.rules.push({ ...base, ...scoreRow(row, rules, data) });
    if (llm) {
      const l = await llmParse(row.utterance, data);
      out.llm.push({ ...base, ...(l ? scoreRow(row, l, data) : { ok: false, fields: {}, got: null }) });
      const h = l ? pickParse({ ...rules }, { ...l }) : rules;
      out.hybrid.push({ ...base, ...scoreRow(row, h, data) });
    }
  }
  return out;
}

function fieldTally(results) {
  const out = {};
  for (const r of results) for (const [k, v] of Object.entries(r.fields)) { out[k] ??= { n: 0, ok: 0 }; out[k].n++; if (v) out[k].ok++; }
  return out;
}

function report(name, results) {
  const all = { n: results.length, ok: results.filter((r) => r.ok).length };
  return [
    `## ${name}: ${all.ok}/${all.n} exact (${pct(all)}%)`, '',
    table('By slice', tally(results, (r) => r.slice)),
    table('By language', tally(results, (r) => r.lang)),
    table('By script', tally(results, (r) => r.script)),
    table('By field', fieldTally(results)),
  ].join('\n');
}

async function main() {
  const rows = loadGolden();
  const res = await evaluate(rows, { llm: !!llmBase });
  const parts = [`# Munshi parser eval\n\n${rows.length} golden utterances (eval/golden). Generated by \`npm run eval\`.\n`,
    report('Rules parser (offline, no key)', res.rules)];
  if (llmBase) parts.push(report('Gemini /api/parse', res.llm), report('Hybrid (what the app keeps)', res.hybrid));
  const misses = res.rules.filter((r) => !r.ok);
  parts.push(`## Rules misses (${misses.length})\n`, ...misses.map((r) =>
    `- \`${r.slice}:${r.row.line}\` "${r.row.utterance}" → ${JSON.stringify(r.got)} (wrong: ${Object.keys(r.fields).filter((k) => !r.fields[k]).join(', ')})`));
  writeFileSync(join(here, 'report.md'), `${parts.join('\n')}\n`);

  const slices = tally(res.rules, (r) => r.slice);
  const total = { n: res.rules.length, ok: res.rules.filter((r) => r.ok).length };
  console.log(`rules: ${total.ok}/${total.n} exact (${pct(total)}%)`);
  for (const [k, t] of Object.entries(slices).sort()) console.log(`  ${k.padEnd(10)} ${t.ok}/${t.n}  ${pct(t)}%`);
  if (llmBase) {
    for (const k of ['llm', 'hybrid']) {
      const t = { n: res[k].length, ok: res[k].filter((r) => r.ok).length };
      console.log(`${k}: ${t.ok}/${t.n} exact (${pct(t)}%)`);
    }
  }
  if (flag('--failures')) {
    for (const r of misses) console.log(`MISS ${r.slice}:${r.row.line} "${r.row.utterance}"\n     got ${JSON.stringify(r.got)}\n     exp ${JSON.stringify(r.row.expected)}`);
  }

  const baselinePath = join(here, 'baseline.json');
  if (flag('--write-baseline')) {
    const b = { total: pct(total), slices: Object.fromEntries(Object.entries(slices).map(([k, t]) => [k, pct(t)])) };
    writeFileSync(baselinePath, `${JSON.stringify(b, null, 2)}\n`);
    console.log('baseline written');
  }
  if (flag('--check')) {
    const b = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const drops = Object.entries(b.slices).filter(([k, v]) => pct(slices[k] || { n: 0, ok: 0 }) < v);
    if (pct(total) < b.total) drops.push(['total', b.total]);
    if (drops.length) {
      console.error(`eval below baseline: ${drops.map(([k, v]) => `${k} (baseline ${v}%)`).join(', ')}`);
      process.exit(1);
    }
    console.log('eval at or above baseline');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
