// Plants one fault at a time in a copy and expects the tests to go red. A fault nobody notices is a hole in the tests.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = 'lib.js'; const S = 'make-no-deployment-mistakes.js';
const FAULTS = [
  ['the CI time stamp stays in the line', L, "  .replace(/^[^\\t\\n]*\\t[^\\t\\n]*\\t\\uFEFF?\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z ?/gm, '')", ''],
  ['the colours gh prints hide the test', L, '(?:\\x1b|\\^\\[)', '(?:\\x1b)'],
  ['a CI path is taken as it is', L, 'i < parts.length', 'i < 1'],
  ['old reds count for ever', L, 'e.red.filter((t) => now - t < REMEMBER_MS).reduce', 'e.red.reduce'],
  ['a slow test is asked every time', L, '!!(e.slow && now - e.slow < 3 * DAY) === asleep', 'true'],
  ['a slow machine teaches', L, 'machineRed(log) || ', ''],
  ['a broken build teaches', L, ' || files.length > TOO_MANY', ''],
  ['a run teaches twice', L, 'ledger.runs.some((r) => r.id === id)', 'false'],
  ['a red test stops nothing', S, "red.push({ what: `${f} is red`", "[].push({ what: `${f} is red`"],
  ['one flaky red stops the push', S, 'x = await go(); // red once', '// red once'],
  ['a test that cannot start stops the push', S, ' || cannotJudge(x.out)', ''],
  ['the budget is soft', S, 'bell = setTimeout(ok, budget)', 'bell = setTimeout(ok, budget * 100)'],
  ['a slow test is not remembered', S, 'e.slow = Date.now();', ';'],
  ['one slow run sets a test aside', S, 'if (e.late) e.slow', 'if (true) e.slow'],
  ['a slow test is called green', S, 'aside.push(`${f} (over ${r.conf.perTest} s)`);', ''],
  ['a slow test that cannot start is called green', S, 'aside.push(`${f} (cannot start here)`);', ''],
  ['a slow quick check is called green', S, 'aside.push(`${name} (over ${r.conf.perTest} s)`);', ''],
  ['a slow test set aside is not mentioned', S, 'aside.push(`${f} (slow lately)`);', ';'],
  ['a slow check: what it started runs on', S, '$order += $id; $more = $true', ''],
  ['a slow check: the end of it dies with the check', S, 'detached: true, stdio', 'stdio'],
  ['a slow check: what starts while it is ended runs on', S, 'in 1..20)', 'in 1..1)'],
  ['run loses the exit code', S, 'return x.code ?? 1;', 'return 0;'],
  ['a quick check stops nothing', S, 'if (x.code) red.push({ what: `${name} is red`', 'if (false) red.push({ what: `${name} is red`'],
  ['a clash always stops the push', S, "if (r.conf.merge === 'refuse') red.push", 'if (true) red.push'],
  ['a clash never stops the push', S, "if (r.conf.merge === 'refuse') red.push", 'if (false) red.push'],
  ['somebody else\'s hook is overwritten', S, 'if (existsSync(file) && !mine)', 'if (false)'],
  ['the skip is ignored', S, 'if (process.env.MNDM_SKIP)', 'if (false)'],
  ['a test sees the git folder of the push', S, "!/^GIT_(DIR|", "!/^GIT_(NOPE|"],
  ['a fault in it stops the push', S, "process.exit(verb === 'check' || verb === 'claude-hook' ? 0 : 2)", 'process.exit(2)'],
  ['the deploy starts on red', S, 'return no || (', 'return ('],
  ['Claude Code: it acts in a repo that never turned it on', S, "if (!existsSync(join(r.dir, 'on'))) return 0;", ''],
  ['Claude Code: a merge request is not asked', S, 'gh\\s+pr\\s+(create|merge|ready)|', ''],
  ['Claude Code: a deploy is not asked', S, ' && !r.conf.deploy.some((d) => new RegExp(d).test(line))', ''],
  ['a HEAD that git did not give waves the push through', L, "head !== '' && ", ''],
  ['a slow git is taken for an empty answer', S, "if (x.late) throw new Error('git did not answer in time'); ", ''],
  ['time limit: the first red file is blamed', L, 'all.findLast((p) => p.at < m.index)?.file', 'all[0]?.file'],
  ['time limit: a stopped test is dropped', L, '(ledger.limits ??= {})[f] = { ms, at };', ''],
  ['time limit: a stopped test is told for ever', L, 'now - l.at > 7 * DAY', 'false'],
  ['time limit: the default is not named', L, 'unset.push(file)', 'void file'],
  ['time limit: a limit set elsewhere is not seen', L, 'if (all.some(({ text }) => ELSEWHERE.test(text))) return null;', ''],
  ['time limit: a close call is not named', L, 'ms < limit && ms >= limit / 4', 'false'],
  ['time limit: a test with a limit of its own is named', L, 'ms < limit && ', ''],
  ['time limit: the check keeps the default to itself', S, 'if (limit?.unset.length) notes.push(', 'if (false) notes.push('],
  ['time limit: the check keeps a stopped test to itself', S, 'for (const [f, l] of stopped) notes.push(', 'for (const [f, l] of []) notes.push('],
  ['time limit: the check keeps a close call to itself', S, 'if (close) notes.push(', 'if (false) notes.push('],
  ['uninstall leaves it on', S, "rmSync(join(r.dir, 'on'), { force: true });", ''],
];
const one = ([name, file, a, b]) => new Promise((done) => {
  const src = readFileSync(join(ROOT, file), 'utf8');
  if (src.split(a).length !== 2) return done([name, `NOT PLANTED (${src.split(a).length - 1} places)`]);
  const d = mkdtempSync(join(tmpdir(), 'make-no-deployment-mistakes-fault-'));
  for (const f of [L, S, 'package.json', 'test/make-no-deployment-mistakes.test.js']) cpSync(join(ROOT, f), join(d, f), { recursive: true });
  writeFileSync(join(d, file), src.replace(a, () => b));
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const p = spawn(process.execPath, ['--test', join(d, 'test', 'make-no-deployment-mistakes.test.js')], { cwd: d, env, stdio: 'ignore' });
  p.on('close', (code) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a test process still ends */ } done([name, code ? 'killed' : 'SURVIVED']); });
});
if (process.argv[2]) FAULTS.splice(0, FAULTS.length, ...FAULTS.filter(([name]) => name.includes(process.argv[2]))); // only some of them
let i = 0; let bad = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < FAULTS.length) { const [name, r] = await one(FAULTS[i++]); if (r !== 'killed') bad++; console.log(`${r.padEnd(10)} ${name}`); }
}));
console.log(bad ? `RED: ${bad} not caught` : `GREEN: ${FAULTS.length} of ${FAULTS.length} faults caught`);
process.exit(bad ? 1 : 0);
