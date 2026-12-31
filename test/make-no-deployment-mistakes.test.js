import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cannotJudge, closeTo, elsewhere, forget, limitOf, machineRed, namedIn, rank, reason, stoppedIn, teach, toTracked } from '../lib.js';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'make-no-deployment-mistakes.js');
const DAY = 864e5;
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const PASS = "import {test} from 'node:test'; test('t', () => {});\n";
const FAIL = "import {test} from 'node:test'; import assert from 'node:assert'; test('t', () => { assert.equal(1, 2, 'totals differ'); });\n";
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_|^NODE_TEST|^MNDM/.test(k)));
// Wide limits: these tests are about what it decides, not about how fast this machine starts Node. A test about a limit sets its own.
// A test that writes its own settings starts from these too: without them it gets the 20 s of the defaults, and a busy machine turns it red.
const WIDE = { perTest: 60, budget: 150 };
let base; let n = 0;
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const cli = (cwd, args, o = {}) => new Promise((ok) => { const p = execFile(process.execPath, [CLI, ...args], { cwd, maxBuffer: 1e8, env: { ...env, MNDM_GIT_MS: '90000', ...o.env } }, (e, a, b) => ok({ code: e ? e.code : 0, out: a + b })); p.stdin.on('error', () => {}); p.stdin.end(o.input ?? ''); });
/** A small repo with test/a (green) and test/b (red). */
function make(files = {}) {
  const d = join(base, `r${n++}`);
  cpSync(join(base, 'template'), d, { recursive: true });
  for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), s); }
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'x', '--allow-empty');
  return d;
}
const redLog = (...f) => f.map((x) => `test at ${x}:3:1`).join('\n');
const ledgerOf = (d) => JSON.parse(readFileSync(join(d, '.git', 'make-no-deployment-mistakes', 'ledger.json'), 'utf8'));

describe('make-no-deployment-mistakes', { concurrency: 4 }, () => {
  before(() => {
    base = mkdtempSync(join(tmpdir(), 'make-no-deployment-mistakes-'));
    const t = join(base, 'template');
    mkdirSync(join(t, 'test'), { recursive: true });
    writeFileSync(join(t, 'package.json'), '{"type":"module"}');
    writeFileSync(join(t, 'make-no-deployment-mistakes.json'), JSON.stringify(WIDE));
    writeFileSync(join(t, 'test', 'a.test.js'), PASS);
    writeFileSync(join(t, 'test', 'b.test.js'), FAIL);
    git(t, 'init', '-q', '-b', 'main'); git(t, 'config', 'user.name', 't'); git(t, 'config', 'user.email', 't@t');
    git(t, 'add', '-A'); git(t, 'commit', '-qm', 'start');
  });
  after(() => rmSync(base, { recursive: true, force: true, maxRetries: 25 })); // waits for programs that are still being ended; red when one was left

  it('reads the red files out of node, pytest, jest, vitest and GitHub logs', () => {
    assert.deepEqual(namedIn('test at test/a.test.js:3:1\n\x1b[31mtest at file:///home/me/app/test/b.test.mjs:9:1\x1b[0m'), ['test/a.test.js', 'home/me/app/test/b.test.mjs']);
    assert.deepEqual(namedIn("  location: 'C:\\app\\test\\a.test.js:1:1'"), ['C:/app/test/a.test.js']);
    assert.deepEqual(namedIn(String.raw`  location: 'C:\\app\\test\\a.test.js:1:1'`), ['C:/app/test/a.test.js']); // as Node writes it: every backslash twice
    assert.deepEqual(namedIn('FAILED tests/test_x.py::test_one - assert 1 == 2\nERROR tests/test_y.py'), ['tests/test_x.py', 'tests/test_y.py']);
    assert.deepEqual(namedIn('FAIL src/cart.test.ts\n FAIL  src/tax.spec.tsx > rounds up\nPASS src/ok.test.ts'), ['src/cart.test.ts', 'src/tax.spec.tsx']);
    assert.deepEqual(namedIn('ci\ttest\t2026-12-01T10:00:00.1Z ^[[0m^[[7m^[[1m^[[31m FAIL ^[[39m^[[22m^[[27m^[[0m ^[[2msrc/^[[22m^[[1mcart.test.ts^[[22m'), ['src/cart.test.ts']);
    assert.deepEqual(namedIn('build\tRun tests\t2026-12-01T10:00:00.1234567Z FAILED tests/test_x.py::t - boom'), ['tests/test_x.py']);
  });
  it('finds the tracked file behind a path from a CI machine, and nothing else', () => {
    const tracked = new Set(['test/a.test.js']);
    assert.equal(toTracked('/home/runner/work/app/app/test/a.test.js', tracked), 'test/a.test.js');
    assert.equal(toTracked('/etc/passwd.js', tracked), null);
  });
  it('names the test that its own time limit stopped, and not the red one beside it', () => {
    const log = 'FAIL  test/a.test.js > sums\nAssertionError: 1 == 2\nFAIL  test/b.test.js > \x1b[2mdraws\x1b[22m\nError: Test timed out in 5000ms.\n';
    assert.deepEqual(stoppedIn(log), [{ file: 'test/b.test.js', ms: 5000 }]);
    assert.deepEqual(stoppedIn('FAIL src/c.test.ts\n  thrown: "Exceeded timeout of 7000 ms for a test.'), [{ file: 'src/c.test.ts', ms: 7000 }]);
    assert.deepEqual(stoppedIn("test at test/d.test.js:1:1\n  'test timed out after 9000ms'"), [{ file: 'test/d.test.js', ms: 9000 }]);
    assert.deepEqual(stoppedIn('FAIL test/a.test.js\nAssertionError: 1 == 2'), []);
    const ledger = { tests: {}, runs: [] };
    assert.deepEqual(teach(ledger, { id: '1', at: 5, log }, new Set(['test/a.test.js', 'test/b.test.js'])), []); // still no word about the code
    assert.deepEqual(ledger.limits, { 'test/b.test.js': { ms: 5000, at: 5 } });
    assert.deepEqual(forget(ledger, 8 * DAY).limits, {});
  });
  it('knows the limit a repo gives its tests, and says nothing where it cannot know', () => {
    const at = (file, text) => limitOf([{ file, text }]);
    assert.deepEqual(at('vitest.config.ts', 'export default { test: { include: [] } }'), { ms: 5000, unset: ['vitest.config.ts'] });
    assert.deepEqual(at('app/jest.config.js', 'module.exports = { testEnvironment: "node" }'), { ms: 5000, unset: ['app/jest.config.js'] });
    assert.deepEqual(at('vitest.config.ts', 'test: { testTimeout: 60_000 }'), { ms: 60000, unset: [] });
    assert.deepEqual(at('vitest.config.ts', 'test: { testTimeout: 60 * 1000 }'), { ms: 60000, unset: [] });
    for (const text of ['test: { testTimeout: SLOW }', 'mergeConfig(base, { test: {} })', 'module.exports = { preset: "ours" }']) assert.equal(at('vitest.config.ts', text), null, text);
    assert.deepEqual(at('jest.config.js', "module.exports = { preset: 'ts-jest' }"), { ms: 5000, unset: ['jest.config.js'] });
    assert.deepEqual(limitOf([{ file: 'a/jest.config.js', text: "{ preset: 'ours' }" }, { file: 'b/jest.config.js', text: '{}' }]), { ms: 5000, unset: ['b/jest.config.js'] });
    assert.equal(at('vite.config.ts', 'export default { plugins: [] }'), null);
    assert.equal(limitOf([{ file: 'jest.config.js', text: '{}' }, { file: 'jest.setup.js', text: 'jest.setTimeout(30000)' }]), null);
    assert.equal(limitOf([{ file: 'vitest.config.ts', text: 'test: {}' }, { file: 'package.json', text: '"test": "vitest run --testTimeout=30000"' }]), null);
    assert.equal(limitOf([]), null);
  });
  it('sees a green test that comes close to its limit', () => {
    assert.equal(closeTo(' ✓ quick 12ms\n ✓ draws 1812ms\n ✓ sums (1300 ms)\n', 5000), 1812);
    assert.equal(closeTo(' ✓ draws 1200ms\n', 5000), 0);
    assert.equal(closeTo(' ✓ has a limit of its own 9000ms\n', 5000), 0);
    assert.equal(closeTo(' ✓ test/a.test.js (9 tests) 4000ms\n', 5000), 0); // the file, not a test
  });
  it('asks the test that broke most and latest first; an old or a slow one not at all', () => {
    const now = 100 * DAY;
    assert.deepEqual(rank({ once: { red: [now - DAY] }, often: { red: [now - DAY, now - 2 * DAY] }, old: { red: [now - 31 * DAY] }, slow: { red: [now], slow: now - DAY } }, now), ['often', 'once']);
    assert.deepEqual(rank({ a: { red: [now] }, b: { red: [now - DAY] } }, now, 1), ['a']);
  });
  it('learns nothing from a slow machine, a broken build or the same run twice', () => {
    const tracked = new Set(Array.from({ length: 20 }, (_, i) => `t${i}.js`));
    const l = { tests: {}, runs: [] };
    assert.deepEqual(teach(l, { id: '1', at: 1, log: `${redLog('t1.js')}\nError: ENOSPC` }, tracked), []);
    assert.deepEqual(teach(l, { id: '2', at: 1, log: redLog(...tracked) }, tracked), []);
    assert.deepEqual(teach(l, { id: '3', at: 1, log: redLog('t1.js') }, tracked), ['t1.js']);
    assert.deepEqual(teach(l, { id: '3', at: 1, log: redLog('t1.js') }, tracked), []);
    assert.deepEqual(l.tests, { 't1.js': { red: [1] } });
    assert.deepEqual(forget(l, 31 * DAY).tests, {});
    assert.equal(machineRed('AssertionError: 1 == 2'), false);
  });
  it('gives the reason in one line', () => assert.equal(reason('noise\n  AssertionError [ERR]: totals differ\nmore'), 'AssertionError [ERR]: totals differ'));

  it('Node 20 writes TAP into a pipe: the reason is the test\'s own words, not the name of the error', () => {
    const tap = (error) => `TAP version 13\nnot ok 1 - two shirts\n  ---\n  failureType: 'testCodeFailure'\n  error: ${error}\n  code: 'ERR_ASSERTION'\n  name: 'AssertionError'\n`;
    assert.equal(reason(tap("'two shirts cost 40'")), 'two shirts cost 40');
    assert.equal(reason(tap('|-\n    Expected values to be strictly equal:\n    \n    42 !== 40')), 'Expected values to be strictly equal:');
    assert.equal(reason(tap("'1 subtest failed'")), "name: 'AssertionError'");
    assert.match(reason('error: no upstream\nAssertionError: 42 !== 40'), /42 !== 40/); // git's own words
  });
  it('knows nothing at first and lets the push go', async () => {
    const r = await cli(make(), ['check']);
    assert.equal(r.code, 0); assert.match(r.out, /NOTHING WAS TESTED/);
  });
  it('stops on a test that broke before and is red again, with the reason and the command', async () => {
    const d = make();
    assert.match((await cli(d, ['learn'], { input: redLog('/home/runner/work/x/x/test/b.test.js') })).out, /learned test\/b\.test\.js/);
    const r = await cli(d, ['check']);
    assert.equal(r.code, 1); assert.match(r.out, /test\/b\.test\.js is red: .*totals differ/); assert.match(r.out, /node --test test\/b\.test\.js/);
  });
  it('lets it go once the test is mended', async () => {
    const d = make({ 'test/b.test.js': PASS });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    const r = await cli(d, ['check']);
    assert.equal(r.code, 0); assert.match(r.out, /1 of 1 test files ran/);
  });
  it('does not stop on a test that is red once and green the next time', async () => {
    const d = make({ 'test/b.test.js': "import {existsSync, writeFileSync} from 'node:fs'; if (!existsSync('.git/once')) { writeFileSync('.git/once', ''); throw new Error('flaky'); }\n" });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    assert.equal((await cli(d, ['check'])).code, 0);
    assert.ok(existsSync(join(d, '.git', 'once')));
  });
  it('does not stop on a test that cannot start here', async () => {
    const d = make({ 'test/b.test.js': "import 'not-installed-here';\n" });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    assert.equal((await cli(d, ['check'])).code, 0);
  });
  it("runs a worktree's python tests with the venv of the main checkout, its own first", async () => {
    // Magestican DJ 2026-12-30: a venv is not in git, so in a worktree 0 of 12 test files ran, "cannot start here"
    const d = make({ '.gitignore': '.venv\n', 'tests/test_x.py': '' }); const w = `${d}-wt`;
    git(d, 'worktree', 'add', '-q', w);
    const py = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
    // node stands in for python: it refuses `-m pytest`, and the command in the message names which one was started
    const venv = (at) => { mkdirSync(dirname(join(at, py)), { recursive: true }); cpSync(process.execPath, join(at, py)); };
    await cli(d, ['learn'], { input: 'FAILED tests/test_x.py::t - boom' });
    venv(d); const main = (await cli(w, ['check'])).out.replace(/\\/g, '/');
    venv(w); const own = (await cli(w, ['check'])).out.replace(/\\/g, '/');
    assert.match(main, new RegExp(`run it alone: \\S*/r\\d+/${py}`)); assert.match(own, new RegExp(`run it alone: \\S*/r\\d+-wt/${py}`));
  });
  it('runs the tests of a Python repo that has no pytest with unittest', { skip: spawnSync(PYTHON, ['--version']).status !== 0 }, async () => {
    // the heavy queue 2026-12-31: 0 of 12 test files ran, "cannot start here", and all of them were plain unittest
    const suite = (body) => `import unittest\nclass T(unittest.TestCase):\n    def test_a(self):\n        ${body}\n`;
    const d = make({
      'pytest.py': "import sys\nsys.exit('No module named pytest')\n", // as python says it, also where pytest is installed
      'tests/test_good.py': suite('pass'), 'tests/test_bad.py': suite("self.assertEqual(1, 2, 'boom')"), 'tests/test_plain.py': 'def test_a(): assert False\n',
    });
    await cli(d, ['learn'], { input: ['good', 'bad', 'plain'].map((n) => `FAILED tests/test_${n}.py::t - boom`).join('\n') });
    const x = await cli(d, ['check']);
    assert.equal(x.code, 1, x.out);
    assert.match(x.out, /tests\/test_bad\.py is red/); assert.match(x.out, /run it alone: \S+ -m unittest -f tests\/test_bad\.py/);
    assert.ok(cannotJudge('Ran 0 tests in 0.000s\n\nOK')); // before Python 3.12 that ended with 0
    assert.doesNotMatch(x.out, /test_(?:good|plain)\.py/);
  });
  it('says that the tests have no room in time, and stops nothing for it', async () => {
    const d = make({
      'test/b.test.js': PASS,
      'vitest.config.js': 'export default { test: {} };\n',
      'node_modules/vitest/vitest.mjs': "console.log(' ✓ draws 1812ms');\n",
    });
    const log = 'FAIL  test/b.test.js > draws\nError: Test timed out in 5000ms.\n';
    assert.match((await cli(d, ['learn'], { input: log })).out, /no new test.*test\/b\.test\.js was stopped by its 5 s limit/s);
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    const x = await cli(d, ['check']);
    assert.equal(x.code, 0, x.out);
    assert.match(x.out, /note: tests here are stopped after 5 s, the default nobody chose \(vitest\.config\.js\).*testTimeout: 60000/);
    assert.match(x.out, /note: test\/b\.test\.js was stopped by its 5 s limit lately/);
    assert.match(x.out, /note: test\/b\.test\.js: its slowest test took 1\.8 s of the 5 s/);
  });
  it('keeps to its budget and says so', async () => {
    const d = make({ 'test/b.test.js': 'setInterval(() => {}, 1000);\n', 'make-no-deployment-mistakes.json': '{"budget":4,"perTest":60}' });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    const r = await cli(d, ['check']);
    assert.equal(r.code, 0); assert.match(r.out, /NOTHING WAS TESTED, it is out of its/);
    // its own count: the budget starts once Node and the first git calls are through, and a full machine takes long over those
    const { s } = JSON.parse(readFileSync(join(d, '.git', 'make-no-deployment-mistakes', 'checks.jsonl'), 'utf8').trim());
    assert.ok(s < 30, `${s} s`);
  });
  it('a test there was no time left for: it says that it is out of time', async () => {
    const d = make({ 'make-no-deployment-mistakes.json': '{"budget":1,"look":false,"merge":"off"}' });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    const r = await cli(d, ['check']);
    assert.equal(r.code, 0); assert.match(r.out, /NOTHING WAS TESTED, it is out of its/); assert.match(r.out, /b\.test\.js \(no time left\)/);
  });
  it('remembers a test over its own limit as slow and leaves it to CI', async () => {
    const d = make({ 'test/b.test.js': 'setInterval(() => {}, 1000);\n', 'make-no-deployment-mistakes.json': '{"budget":50,"perTest":2}' });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    // once can be a busy machine, so it is asked again; the second time in a row it is set aside
    let r = await cli(d, ['check']);
    assert.equal(r.code, 0); assert.ok(!ledgerOf(d).tests['test/b.test.js'].slow);
    r = await cli(d, ['check']);
    assert.equal(r.code, 0); assert.ok(ledgerOf(d).tests['test/b.test.js'].slow);
  });
  it('never calls a test green that did not finish', async () => {
    // 1.0.1 on a full machine: "0 of 1 ran, all green", and at the next push "no test went red here"
    const d = make({ 'test/b.test.js': 'setInterval(() => {}, 1000);\n', 'make-no-deployment-mistakes.json': '{"budget":50,"perTest":2}' });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    for (const why of [/over 2 s/, /over 2 s/, /slow lately/]) {
      const r = await cli(d, ['check']);
      assert.equal(r.code, 0); assert.doesNotMatch(r.out, /all green|no test went red/);
      assert.match(r.out, /0 of 1 test files ran/); assert.match(r.out, /Left to CI: test\/b\.test\.js/); assert.match(r.out, why);
    }
    // not about a limit: on a full machine Node once took longer to start than the 60 s of the template (2026-12-30)
    const e = make({ 'test/b.test.js': "import 'not-installed-here';\n", 'make-no-deployment-mistakes.json': '{"budget":600,"perTest":240}' });
    await cli(e, ['learn'], { input: redLog('test/b.test.js') });
    const r = await cli(e, ['check']);
    assert.doesNotMatch(r.out, /all green/); assert.match(r.out, /cannot start here/);
  });
  it('a quick check that did not finish is not called green', async () => {
    const d = make({ 'make-no-deployment-mistakes.json': JSON.stringify({ perTest: 2, checks: [{ name: 'lint', run: 'node -e "setInterval(() => {}, 1000)"' }] }) });
    const r = await cli(d, ['check']);
    assert.equal(r.code, 0); assert.doesNotMatch(r.out, /all green/); assert.match(r.out, /Left to CI: lint/);
  });
  it('ends everything a slow check started, also what starts while it is being ended', { skip: process.platform !== 'win32' && 'a process group ends as one there' }, async () => {
    // 2026-12-29: Node ends its own children when it exits, so the taskkill of a check that was over its time died with the check,
    // and what the test had started ran on for ever. MNDM_END_MS holds the gap between list and kill open: a program starts in it.
    // Everything here also ends by itself: at most 60 programs, 4 minutes each.
    const mark = 10000 + (process.pid % 50000);
    const d = make({
      'busy.cmd': `@echo x> started\r\n@for /L %%i in (1,1,60) do @(start /b ping -n 240 -l ${mark} 127.0.0.1 >nul & ping -n 2 127.0.0.1 >nul)\r\n`,
      'make-no-deployment-mistakes.json': JSON.stringify({ perTest: 8, checks: [{ name: 'busy', run: 'cmd /c .\\busy.cmd' }] }),
    });
    assert.match((await cli(d, ['check'], { env: { MNDM_END_MS: '3000' } })).out, /Left to CI: busy/);
    assert.ok(existsSync(join(d, 'started')));
    const left = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$t = Get-Date
do { $n = @(Get-CimInstance Win32_Process -Filter "Name='ping.exe'" | Where-Object { $_.CommandLine -match ' -l ${mark} ' }).Count; if ($n) { Start-Sleep -Milliseconds 500 } } while ($n -and ((Get-Date) - $t).TotalSeconds -lt 60); $n`], { encoding: 'utf8' }).stdout.trim();
    assert.equal(left, '0', `${left} programs still run`);
  });
  it('run passes your command through, keeps its exit code and learns from a red', async () => {
    const d = make();
    const r = await cli(d, ['run', '--', 'node', '--test', 'test/b.test.js']);
    assert.equal(r.code, 1); assert.match(r.out, /totals differ/); assert.match(r.out, /learned test\/b\.test\.js/);
    assert.equal((await cli(d, ['run', '--', 'node', '--test', 'test/a.test.js'])).code, 0);
    assert.deepEqual(Object.keys(ledgerOf(d).tests), ['test/b.test.js']);
  });
  it('quick checks from make-no-deployment-mistakes.json stop it too', async () => {
    const d = make({ 'make-no-deployment-mistakes.json': JSON.stringify({ ...WIDE, checks: [{ name: 'lint', run: 'node -e "process.exit(1)"', fix: 'npm run lint -- --fix' }] }) });
    const r = await cli(d, ['check']);
    assert.equal(r.code, 1); assert.match(r.out, /lint is red/); assert.match(r.out, /npm run lint -- --fix/);
  });
  it('says when the branch does not merge, and stops only when asked to', async () => {
    const d = make({ 'f.txt': 'one\n' });
    git(d, 'checkout', '-qb', 'work'); writeFileSync(join(d, 'f.txt'), 'two\n'); git(d, 'commit', '-qam', 'w');
    git(d, 'checkout', '-q', 'main'); writeFileSync(join(d, 'f.txt'), 'three\n'); git(d, 'commit', '-qam', 'm');
    git(d, 'remote', 'add', 'origin', d); git(d, 'fetch', '-q', 'origin'); git(d, 'checkout', '-q', 'work');
    writeFileSync(join(d, 'make-no-deployment-mistakes.json'), JSON.stringify({ ...WIDE, base: 'origin/main' }));
    const r = await cli(d, ['check']); assert.equal(r.code, 0); assert.match(r.out, /does not merge with origin\/main: f\.txt/);
    writeFileSync(join(d, 'make-no-deployment-mistakes.json'), JSON.stringify({ ...WIDE, base: 'origin/main', merge: 'refuse' }));
    assert.equal((await cli(d, ['check'])).code, 1);
  });
  it('learns from GitHub Actions through gh, once per run', { skip: process.platform === 'win32' && 'the stand-in for gh is a shell script' }, async () => {
    const d = make(); const bin = join(base, 'bin'); mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\nif [ "$2" = list ]; then echo '[{"databaseId":7,"createdAt":"${new Date().toISOString()}"}]'; else printf 'ci\\ttest\\t2026-12-01T10:00:00.1Z test at /home/runner/work/x/x/test/b.test.js:1:1\\n'; fi\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    const e = { env: { PATH: `${bin}${delimiter}${process.env.PATH}` } };
    assert.match((await cli(d, ['learn', '--github'], e)).out, /read 1 red run, learned test\/b\.test\.js/);
    assert.match((await cli(d, ['learn', '--github'], e)).out, /read 0 red runs/);
  });
  it('the hook stops a real push, and is skipped, removed and kept off a hook that is not its own', async () => {
    const d = make(); const remote = join(base, `remote${n++}`); git(base, 'init', '-q', '--bare', remote); git(d, 'remote', 'add', 'origin', remote);
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    assert.equal((await cli(d, ['install'])).code, 0);
    const push = (o = {}) => spawnSync('git', ['push', 'origin', 'main'], { cwd: d, encoding: 'utf8', env: { ...env, ...o } });
    const stopped = push(); assert.notEqual(stopped.status, 0); assert.match(stopped.stdout + stopped.stderr, /test\/b\.test\.js is red/);
    assert.equal(push({ MNDM_SKIP: '1' }).status, 0);
    await cli(d, ['uninstall']); assert.ok(!existsSync(join(d, '.git', 'hooks', 'pre-push')));
    writeFileSync(join(d, '.git', 'hooks', 'pre-push'), '#!/bin/sh\nexit 0\n');
    assert.equal((await cli(d, ['install'])).code, 2); assert.equal(readFileSync(join(d, '.git', 'hooks', 'pre-push'), 'utf8'), '#!/bin/sh\nexit 0\n');
  });
  it('before starts the deploy only when nothing is red', async () => {
    const d = make({ 'deploy.js': "import {writeFileSync} from 'node:fs'; writeFileSync('live', '');\n" });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    assert.equal((await cli(d, ['before', '--', 'node', 'deploy.js'])).code, 1); assert.ok(!existsSync(join(d, 'live')));
    writeFileSync(join(d, 'test', 'b.test.js'), PASS);
    assert.equal((await cli(d, ['before', '--', 'node', 'deploy.js'])).code, 0); assert.ok(existsSync(join(d, 'live')));
  });
  it('Claude Code: stops a merge request and a deploy, learns from a red run, and does nothing where it was not turned on', async () => {
    const d = make({ 'make-no-deployment-mistakes.json': JSON.stringify({ ...WIDE, deploy: ['npm run deploy'] }) });
    const hook = (hook_event_name, command, more) => cli(d, ['claude-hook'], { input: JSON.stringify({ hook_event_name, cwd: d, tool_use_id: command, tool_input: { command }, ...more }) });
    const red = { error: `Exit code 1\n${redLog('test/b.test.js')}` };
    (await hook('PostToolUseFailure', 'npm test', red));
    assert.ok(!existsSync(join(d, '.git', 'make-no-deployment-mistakes', 'ledger.json')), 'learned in a repo where it is off');
    await cli(d, ['install']);
    (await hook('PostToolUseFailure', 'npm test', red));
    for (const c of ['gh pr create --fill', 'gh api repos/me/shop/pulls -f title=x', 'npm run deploy']) {
      const o = JSON.parse((await hook('PreToolUse', c)).out).hookSpecificOutput;
      assert.equal(o.permissionDecision, 'deny'); assert.match(o.permissionDecisionReason, /test\/b\.test\.js is red/);
    }
    assert.equal((await hook('PreToolUse', 'ls')).out, '');
    await cli(d, ['uninstall']);
    assert.equal((await hook('PreToolUse', 'gh pr create')).out, '');
    assert.equal((await cli(d, ['claude-hook'], { input: 'not json' })).code, 0);
  });
  it('a test run from the hook does not see the git folder of the push', async () => {
    const d = make({ 'test/b.test.js': "import {test} from 'node:test'; import assert from 'node:assert'; test('t', () => assert.equal(process.env.GIT_DIR, undefined));\n" });
    await cli(d, ['learn'], { input: redLog('test/b.test.js') });
    assert.match((await cli(d, ['check'], { env: { GIT_DIR: join(d, '.git') } })).out, /1 of 1 test files ran/);
  });
  it('a git that is too slow is called slow, and an unknown HEAD does not wave a push through', async () => {
    // 2026-12-28: at 100 % CPU git took over 15 s, and a red push went out as "a commit that is not checked out here"
    assert.equal(elsewhere(['aaa'], ''), false);
    assert.equal(elsewhere(['aaa'], 'aaa'), false);
    assert.equal(elsewhere(['aaa'], 'bbb'), true);
    const r = await cli(make(), ['check'], { env: { MNDM_GIT_MS: '1' } });
    assert.equal(r.code, 0); assert.match(r.out, /git did not answer in time/); assert.doesNotMatch(r.out, /not inside a git|no test went red/);
  });
  it('fails open: no repo, or a broken make-no-deployment-mistakes.json', async () => {
    const none = join(base, 'none'); mkdirSync(none);
    assert.equal((await cli(none, ['check'], { env: { GIT_CEILING_DIRECTORIES: base } })).code, 0);
    const r = await cli(make({ 'make-no-deployment-mistakes.json': '{oops' }), ['check']);
    assert.equal(r.code, 0); assert.match(r.out, /not valid JSON/);
  });
});
