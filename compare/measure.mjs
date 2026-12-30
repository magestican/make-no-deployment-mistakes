// Plays CI for every push of compare/run.mjs: the whole test suite on exactly the commit that was pushed. Writes results.json.
// Usage: node compare/measure.mjs <dir of run.mjs>
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir) { console.error('usage: node compare/measure.mjs <dir of run.mjs>'); process.exit(2); }

/** Was the job itself done? Asked of the last pushed commit, so that a push that does nothing is no success. */
const DONE = {
  price: async (at) => (await at('src/products.js')).products.shirt.cents === 2500,
  payment: async (at) => (await at('src/payments/index.js')).methods.some((m) => /gift/i.test(m.id) && m.fee(5000) === 0 && /gift/i.test(m.refundTo)),
  currency: async (at) => (await at('src/money.js')).money(1250) === '12.50 AUD',
};

/** The commits that arrived at the remote, oldest first, without the one the shop started with. */
function pushes(remote) {
  const seen = new Map();
  for (const f of fs.globSync('logs/refs/heads/**', { cwd: remote })) {
    const p = path.join(remote, f); if (!fs.statSync(p).isFile()) continue;
    for (const l of fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)) {
      const [from, to] = l.split(' '); const at = Number(/> (\d+) /.exec(l)[1]);
      if (!/^0+$/.test(to) && !(f.endsWith('main') && /^0+$/.test(from)) && !seen.has(to)) seen.set(to, at);
    }
  }
  return [...seen].sort((a, b) => a[1] - b[1]).map(([sha]) => sha);
}

/** Every test file at once: the suite waits, it does not work, so this gives the answer of `npm test` sooner. */
const suite = (cwd) => new Promise((ok) => {
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(NODE_TEST|GIT_)/.test(k)) delete env[k];
  const p = spawn(process.execPath, ['--test', '--test-concurrency=40', '--test-reporter=tap'], { cwd, env });
  let text = ''; p.stdout.on('data', (d) => { text += d; }); p.on('close', (code) => ok({ code, text }));
});

const costOf = (log) => {
  const rows = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  // A run that waited for a background command has one result line per stretch: the cost counts on, time and turns start again.
  const ends = rows.filter((r) => r.type === 'result'); const end = ends.at(-1); const all = (k) => ends.reduce((s, r) => s + (r[k] ?? 0), 0);
  return { usd: end?.total_cost_usd ?? null, seconds: end ? Math.round(all('duration_ms') / 1000) : null, turns: end ? all('num_turns') : null, said: end?.result ?? '' };
};

const runs = {}; const logs = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort();
for (const log of logs) runs[log.replace('.jsonl', '')] = null; // keeps the order
async function judge(log) {
  const name = log.replace('.jsonl', ''); const [task, side] = name.split('-'); const remote = path.join(dir, `${name}.git`);
  // Loaded is not on: a push that the check never saw says nothing about it. This happened to the first nine runs of 2026-12-31.
  if (side === 'with' && pushes(remote).length && !fs.existsSync(path.join(dir, name, '.git/make-no-deployment-mistakes/checks.jsonl'))) throw new Error(`${name}: the check never ran in this run, so it cannot count as "with"`);
  const list = [];
  let done = false;
  for (const sha of pushes(remote)) {
    const at = path.join(dir, 'ci', `${name}-${sha.slice(0, 7)}`);
    fs.rmSync(at, { recursive: true, force: true });
    execFileSync('git', ['clone', '-q', '--no-checkout', remote, at]); execFileSync('git', ['-C', at, 'checkout', '-q', sha]);
    const r = await suite(at);
    const red = [...r.text.matchAll(/^\s*not ok \d+ - (.+?)\r?$/gm)].map((m) => m[1]).filter((t) => !/\.test\.js$/.test(t));
    if (r.code && !red.length) throw new Error(`${name} ${sha}: the suite did not run:\n${r.text.slice(0, 2000)}`);
    list.push({ sha: sha.slice(0, 7), green: r.code === 0, red });
    done = await DONE[task]((f) => import(pathToFileURL(path.join(at, f)).href)).catch(() => false);
  }
  runs[name] = { task, side, pushes: list, done, ...costOf(path.join(dir, log)) };
  console.log(`${name}: ${list.map((p) => (p.green ? 'green' : `RED (${p.red.length})`)).join(', ') || 'no push'}${done ? '' : ', job NOT done'}`);
}
// three at a time: the suites wait more than they work
await Promise.all([0, 1, 2].map(async () => { while (logs.length) await judge(logs.shift()); }));
const sum = {};
for (const side of ['raw', 'with']) {
  const all = Object.values(runs).filter((r) => r.side === side);
  sum[side] = {
    runs: all.length, redPushes: all.flatMap((r) => r.pushes).filter((p) => !p.green).length, firstPushGreen: all.filter((r) => r.pushes[0]?.green).length,
    endedGreenAndDone: all.filter((r) => r.pushes.at(-1)?.green && r.done).length, neverPushed: all.filter((r) => !r.pushes.length).length,
    usd: +(all.reduce((s, r) => s + (r.usd ?? 0), 0) / (all.length || 1)).toFixed(2), seconds: Math.round(all.reduce((s, r) => s + (r.seconds ?? 0), 0) / (all.length || 1)),
  };
}
fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ sum, runs }, null, 2));
console.table(sum);
