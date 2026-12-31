// Plants one fault at a time in a copy and expects the tests to go red. A fault nobody notices is a hole in the tests.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = 'lib.js'; const S = 'make-no-deployment-mistakes.js'; const R = 'rules.js';
const FAULTS = [
  ['the CI time stamp stays in the line', L, "  .replace(/^[^\\t\\n]*\\t[^\\t\\n]*\\t\\uFEFF?\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z ?/gm, '')", ''],
  ['the colours gh prints hide the test', L, '(?:\\x1b|\\^\\[)', '(?:\\x1b)'],
  ['the doubled backslashes of TAP hide the test', L, "replace(/\\\\+/g, '/')", "replace(/\\\\/g, '/')"],
  ['a TAP reason is the name of the error', L, 'if (tap >= 0) return', 'if (false) return'],
  ['a TAP reason on the next line is lost', L, "lines[tap + 1] ?? ''", 'lines[tap]'],
  ['the words of git are taken for a TAP reason', L, '!/^TAP version/m.test(out) ? -1 : ', ''],
  ['a CI path is taken as it is', L, 'i < parts.length', 'i < 1'],
  ['old reds count for ever', L, 'e.red.filter((t) => now - t < REMEMBER_MS).reduce', 'e.red.reduce'],
  ['a slow test is asked every time', L, '!!(e.slow && now - e.slow < 3 * DAY) === asleep', 'true'],
  ['a slow machine teaches', L, 'machineRed(log) || ', ''],
  ['a broken build teaches', L, ' || files.length > TOO_MANY', ''],
  ['a run teaches twice', L, 'ledger.runs.some((r) => r.id === id)', 'false'],
  ['a red test stops nothing', S, "red.push({ what: `${f} is red`", "[].push({ what: `${f} is red`"],
  ['one flaky red stops the push', S, 'x = await go(); // red once', '// red once'],
  ['a test that cannot start stops the push', S, ' || cannotJudge(x.out)', ''],
  ['a worktree has no python', S, '[r.root, dirname(dirname(r.dir))].flatMap', '[r.root].flatMap'],
  ["a worktree's own python is passed over", S, '[r.root, dirname(dirname(r.dir))].flatMap', '[dirname(dirname(r.dir)), r.root].flatMap'],
  ['a Python repo without pytest is not tested', S, "how[1][1] === 'pytest' && ", 'false && '],
  ['a file without unittest tests counts as green', L, '|^Ran 0 tests|', '|'],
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
  ['Claude Code: a merge request is not asked', S, '!opensMergeRequest(line)', 'true'],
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
  ['near: what git warns about is taken for its answer', S, "if (apart) err = (err + d).slice(-4e6); else ", ''],
  ['near: the tests near the change are not run', S, '[nearest[k], past[k]]', '[past[k]]'],
  ['near: a test that drives a browser runs', S, " && !HEAVY.test(readFileSync(join(r.root, f), 'utf8'))", ''],
  ['near: a slow test runs every time', S, '!ledger.tests[f]?.slow && !HEAVY', '!HEAVY'],
  ['near: a slow test set aside is not mentioned', S, '...near.filter((f) => ledger.tests[f]?.slow), ', ''],
  ['near: a slow test is not remembered', S, 'ledger.tests[f] ??= { red: [], ...e };', ''],
  ['near: a slow test is forgotten at once', L, ' && !e.late && !(now - e.slow < 3 * DAY)', ''],
  ['near: nothing tested is called green', S, 'if (!asked && !quicks)', 'if (false)'],
  ['no time left for a test is not called out of time', S, 'short = true; ', ''],
  ['near: a slow git is a repo without a main branch', S, "if (x.late) throw new Error('no answer'); ", ''],
  ['near: the time it is given is ignored', S, 'r.conf.perTest = Math.max(r.conf.perTest, Math.round(more / 3));', ''],
  ['near: it cannot be turned off', S, 'if (r.conf.look)', 'if (true)'],
  ['near: a changed test is not asked', R, 'for (const f of changed) want(f, 0);', ''],
  ['near: the test of the same name is not asked', R, 'want(t, 0.7);', ';'],
  ['near: a test that names a changed file is not asked', R, 'want(t, far + about.length);', ';'],
  ['near: a file named everywhere counts as much', R, 'far + about.length', 'far'],
  ['near: a removed file is not looked for', R, 'for (const [, f, g] of rows) {', "for (const [k, f, g] of rows) { if (k === 'D') continue;"],
  ['near: a renamed file is looked for by its new name', R, "? stem(f) : base(f);", "? stem(f) : base(g ?? f);"],
  ['near: every audio.js is the same file', R, '(count.get(base(f)) ?? 1) < 2 || ', 'true || '],
  ['near: a change log counts as code', R, 'HISTORY.test(f) || ', ''],
  ['near: a test that names only a user of the changed file is not asked', R, 'if (near.size < max) {', 'if (false) {'],
  ['near: a test of a user comes before one of the file itself', R, '] }, 1000);', '] }, -1000);'],
  ['near: a user of another audio.js counts', R, '!words.get(w)?.some((f) => means(u, f))', '!words.has(w)'],
  ['near: more tests than asked for', R, '.slice(0, max)', ''],
  ['request: Gitea is not known', R, '(?:gh|glab|tea)', '(?:gh|glab)'],
  ['request: a merge is not asked', R, '|ready|merge)', '|ready)'],
  ['request: another repo named first hides it', R, '(?:(?:-R|--repo)[ =]\\S+\\s+)?', ''],
  ['request: the API is a way around', R, '(BY_API.test(c) && WRITES.test(c) && !READS.test(c))', 'false'],
  ['request: reading the list counts', R, ' && WRITES.test(c)', ''],
  ['request: a GET with fields counts', R, ' && !READS.test(c)', ''],
  ['request: a comment counts', R, "(?=[\"'\\s?]|$)/i;", '/i;'],
  ['request: a call over two lines is missed', R, ".replace(/[\\\\`]\\r?\\n/g, ' ')", ''],
  ['request: the next command lends its flags', R, '.split(/\\s(?:&&|\\|\\|?)\\s|;\\s/)', '.split(/;;;;/)'],
];
const one = ([name, file, a, b]) => new Promise((done) => {
  const src = readFileSync(join(ROOT, file), 'utf8');
  if (src.split(a).length !== 2) return done([name, `NOT PLANTED (${src.split(a).length - 1} places)`]);
  const d = mkdtempSync(join(tmpdir(), 'make-no-deployment-mistakes-fault-'));
  const suite = /^(near|request): /.test(name) ? 'test/rules.test.js' : 'test/make-no-deployment-mistakes.test.js';
  for (const f of [L, S, R, 'package.json', suite]) cpSync(join(ROOT, f), join(d, f), { recursive: true });
  writeFileSync(join(d, file), src.replace(a, () => b));
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const p = spawn(process.execPath, ['--test', join(d, suite)], { cwd: d, env, stdio: 'ignore' });
  p.on('close', (code) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a test process still ends */ } done([name, code ? 'killed' : 'SURVIVED']); });
});
if (process.argv[2]) FAULTS.splice(0, FAULTS.length, ...FAULTS.filter(([name]) => name.includes(process.argv[2].replace(/^!/, '')) !== process.argv[2].startsWith('!'))); // only some of them; '!near:' = all but those
let i = 0; let bad = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < FAULTS.length) { const [name, r] = await one(FAULTS[i++]); if (r !== 'killed') bad++; console.log(`${r.padEnd(10)} ${name}`); }
}));
console.log(bad ? `RED: ${bad} not caught` : `GREEN: ${FAULTS.length} of ${FAULTS.length} faults caught`);
process.exit(bad ? 1 : 0);
