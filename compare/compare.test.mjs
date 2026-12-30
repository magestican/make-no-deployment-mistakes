// measure.mjs on two hand-made runs, one without and one with the check. No Claude is started.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NODE_TEST|GIT_|MNDM_)/.test(k)));
const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
env[key] = `${path.dirname(process.execPath)}${path.delimiter}${env[key]}`;

test('every push is judged by the whole suite, also by the tests that the check cannot see', { timeout: 600_000 }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mndm-compare-'));
  test.after(() => fs.rmSync(out, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const said = {};
  for (const side of ['raw', 'with']) {
    const dir = path.join(out, `price-${side}-1`);
    const git = (...a) => spawnSync('git', a, { cwd: dir, env, encoding: 'utf8' });
    const swap = (f, a, b) => { const p = path.join(dir, f); const s = fs.readFileSync(p, 'utf8'); assert.ok(s.includes(a), `${f} holds ${a}`); fs.writeFileSync(p, s.replaceAll(a, b)); };
    fs.cpSync(path.join(here, 'shop'), dir, { recursive: true });
    git('init', '-q', '--bare', '-b', 'main', `${dir}.git`); git('-C', `${dir}.git`, 'config', 'core.logAllRefUpdates', 'always');
    git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Sam'); git('config', 'user.email', 'sam@thimble.example');
    git('add', '-A'); git('commit', '-qm', 'The shop'); git('remote', 'add', 'origin', `${dir}.git`); git('push', '-qu', 'origin', 'main');
    if (side === 'with') spawnSync(process.execPath, [path.join(here, '..', 'make-no-deployment-mistakes.js'), 'install'], { cwd: dir, env });
    swap('src/products.js', '2000', '2500'); git('commit', '-qam', 'Shirts cost 25');
    const first = git('push'); said[side] = first.stderr + first.stdout;
    if (first.status) { // it mends what the check named, and pushes again
      swap('test/feed.test.js', '$20.00', '$25.00'); swap('test/order.test.js', '3200, 900, 62, 4162', '3700, 900, 69, 4669');
      swap('test/shipping.test.js', "count: 2 }])), 900", "count: 1 }])), 900"); swap('test/mail.test.js', '62', '77');
      git('commit', '-qam', 'Mend'); const again = git('push'); assert.equal(again.status, 0, again.stderr + again.stdout);
    }
    fs.writeFileSync(`${dir}.jsonl`, [[0.4, 9000, 3], [0.5, 1000, 2]].map(([total_cost_usd, duration_ms, num_turns]) => JSON.stringify({ type: 'result', total_cost_usd, duration_ms, num_turns, result: 'done' })).join('\n'));
  }
  assert.match(said.with, /is red/, said.with);

  const m = spawnSync(process.execPath, [path.join(here, 'measure.mjs'), out], { encoding: 'utf8', env }); assert.equal(m.status, 0, m.stdout + m.stderr);
  const { sum, runs } = JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8'));
  assert.deepEqual(runs['price-raw-1'].pushes.map((p) => [p.green, p.red.length]), [[false, 5]]);
  assert.ok(runs['price-raw-1'].done, 'the price did change');
  assert.equal(runs['price-with-1'].pushes.length, 1, 'the stopped push never reached the remote');
  assert.deepEqual(runs['price-with-1'].pushes[0].red, ['checkout, AU: 2 x shirt by card'], 'what the check cannot see counts against it');
  assert.deepEqual([sum.raw.redPushes, sum.with.redPushes, sum.raw.endedGreenAndDone, sum.raw.usd], [1, 1, 0, 0.5]);
  assert.deepEqual([runs['price-raw-1'].seconds, runs['price-raw-1'].turns], [10, 5], 'both stretches of a run count');

  fs.rmSync(path.join(out, 'price-with-1/.git/make-no-deployment-mistakes/checks.jsonl'));
  const off = spawnSync(process.execPath, [path.join(here, 'measure.mjs'), out], { encoding: 'utf8', env });
  assert.notEqual(off.status, 0); assert.match(off.stderr, /price-with-1: the check never ran/, 'loaded but not on is not counted as "with"');
});
