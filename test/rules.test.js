// What the change itself gives away, in repos nothing was ever learned about.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HEAVY, look, neighbours, quoted, shelves } from '../rules.js';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'make-no-deployment-mistakes.js');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_|^NODE_TEST|^MNDM/.test(k)));
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const head = "import {test} from 'node:test'; import assert from 'node:assert'; import {readFileSync} from 'node:fs';\n";
const green = `${head}test('t', () => {});\n`;
const list = (...n) => `export const ALL = [${n.map((x) => `'${x}'`).join(', ')}];\n`;
let base; let n = 0;
const put = (d, files) => { for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); if (s === null) rmSync(join(d, f)); else writeFileSync(join(d, f), s); } };
/** A repo whose main branch holds `was`, with the work `now` on top of it. */
function repo(was, now, { commit = true, conf = {} } = {}) {
  const d = join(base, `r${n++}`); mkdirSync(d);
  put(d, { 'package.json': '{"type":"module"}', 'make-no-deployment-mistakes.json': JSON.stringify({ perTest: 60, budget: 150, ...conf }), ...was });
  git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'was');
  git(d, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  put(d, now);
  if (commit) { git(d, 'add', '-A'); git(d, 'commit', '-qm', 'now', '--allow-empty'); }
  return d;
}
/** The whole tool: only where its answer, its exit code or its memory is the point. */
function work(...a) {
  const d = repo(...a);
  const r = spawnSync(process.execPath, [CLI, 'check'], { cwd: d, encoding: 'utf8', env: { ...env, MNDM_GIT_MS: '90000' } });
  return { d, code: r.status, out: r.stdout + r.stderr };
}
/** Only the look at the change. */
async function told(was, now) {
  const d = repo(was, now);
  const run = (args) => new Promise((ok) => { execFile('git', args, { cwd: d, env, maxBuffer: 1e8 }, (e, out) => ok({ code: e ? e.code : 0, out })); });
  const r = await look({ git: run, from: 'origin/main', read: async (f) => readFileSync(join(d, f), 'utf8') });
  return { near: r.near, out: r.say.map((x) => x.what).join('\n') };
}
const PRICE = { 'src/price.js': "export const price = (n) => n * 20;\n", 'test/totals.test.js': `${head}import {price} from '../src/price.js'; test('two shirts', () => assert.equal(price(2), 40, 'two shirts cost 40'));\n` };
const SHOPS = { 'src/shops/paris.js': '1\n', 'src/shops/tokyo.js': '1\n', 'src/shops/lima99.js': '1\n', 'src/shops/quito.js': '1\n', 'src/all.js': list('paris', 'tokyo', 'lima99', 'quito'), 'docs/PLAN.md': 'paris tokyo lima99 quito\n' };

describe('rules', { concurrency: 4 }, () => {
  before(() => { base = mkdtempSync(join(tmpdir(), 'make-no-deployment-mistakes-rules-')); });
  after(() => rmSync(base, { recursive: true, force: true, maxRetries: 25 }));

  it('stops on a first-time red: the test that names the changed file runs, with nothing learned', () => {
    const r = work(PRICE, { 'src/price.js': 'export const price = (n) => n * 21;\n' });
    assert.equal(r.code, 1, r.out); assert.match(r.out, /test\/totals\.test\.js is red: .*two shirts cost 40/);
  });
  it('looks at files that are not committed yet', () => {
    assert.equal(work(PRICE, { 'src/price.js': 'export const price = (n) => n * 21;\n' }, { commit: false }).code, 1);
  });
  it('says how much it looked at when all is green', () => {
    const r = work(PRICE, { 'src/price.js': 'export const price = (n) => 20 * n;\n' });
    assert.equal(r.code, 0, r.out); assert.match(r.out, /1 changed files looked at; 1 of 1 ran, green \(1 near the change, 0 that broke here lately\)/);
  });
  it('never calls it ok when it tested nothing', () => {
    const r = work({ 'a.txt': 'a\n' }, { 'a.txt': 'b\n' });
    assert.equal(r.code, 0); assert.match(r.out, /NOTHING WAS TESTED/); assert.doesNotMatch(r.out, /\bok\b|green/);
  });
  it('leaves a test that drives a browser to CI', () => {
    assert.match("import { chromium } from 'playwright';", HEAVY); assert.match('from playwright.sync_api import x', HEAVY);
    assert.doesNotMatch("import { price } from '../src/price.js'; // no playwright here", HEAVY);
  });
  it('a new file that a list of its neighbours does not name is told, and the push goes on', () => {
    const r = work(SHOPS, { 'src/shops/osaka.js': '1\n', 'src/use.js': "import './shops/osaka.js';\n", 'src/index.js': "import './use.js';\n" });
    assert.equal(r.code, 0, r.out); assert.match(r.out, /src\/all\.js names 4 of the 4 neighbours of src\/shops\/osaka\.js, but not the new one/);
    assert.doesNotMatch(r.out, /PLAN/); // a plan lists what there was on its day
  });
  it('a new file that the list names is no news', async () => {
    const r = await told(SHOPS, { 'src/shops/osaka.js': '1\n', 'src/all.js': list('paris', 'tokyo', 'lima99', 'quito', 'osaka') });
    assert.equal(r.out, '');
  });
  it('a new module that nothing names is told; one that is used, or started by hand, is not', async () => {
    const r = await told(PRICE, { 'src/refund.js': '1\n', 'src/coupon.js': '1\n', 'src/price.js': "import './coupon.js'; export const price = (n) => 20 * n;\n", 'scripts/cleanup.js': '1\n' });
    assert.match(r.out, /src\/refund\.js is new and no other file names it/); assert.doesNotMatch(r.out, /coupon|cleanup/);
  });
  it('reworded code that a test still quotes is told, as a string and as a pattern', async () => {
    const was = { 'src/door.js': "export const open = () => 'the door is open now';\nexport const shut = () => close(door, 12);\n", 'test/said.test.js': `${head}const t = readFileSync('src/door.js', 'utf8'); test('t', () => { assert.ok(t.includes('the door is open now')); assert.match(t, /close\\(door, \\d+\\)/); });\n` };
    const r = await told(was, { 'src/door.js': "export const open = () => 'the door stands open';\nexport const shut = () => close(gate, 12);\n" });
    assert.match(r.out, /said\.test\.js looks for words that this change took out of src\/door\.js: "the door is open now", ".*close/);
  });
  it('words that moved within the file are not gone', async () => {
    const was = { 'src/door.js': "const a = 1;\nexport const open = () => 'the door is open now';\n", 'test/said.test.js': `${head}test('t', () => assert.ok(readFileSync('src/door.js', 'utf8').includes('the door is open now')));\n` };
    const r = await told(was, { 'src/door.js': "export const open = () => 'the door is open now';\nconst a = 1;\n" });
    assert.equal(r.out, ''); assert.deepEqual(r.near, ['test/said.test.js']);
  });
  it('with an audio.js in every game it asks the test beside the changed one', async () => {
    const was = {}; for (const g of ['ants', 'bees', 'cats']) { was[`games/${g}/src/audio.js`] = '1\n'; was[`games/${g}/src/sound.test.js`] = g === 'ants' ? `${green}// audio.js\n` : "throw new Error('another game'); // audio.js\n"; }
    const r = await told(was, { 'games/ants/src/audio.js': '2\n' });
    assert.deepEqual(r.near, ['games/ants/src/sound.test.js']);
  });
  it('a near test that is slow twice is left alone after that, also when it never broke', () => {
    const r = work({ 'src/price.js': '1\n', 'test/price.test.js': 'setInterval(() => {}, 1000);\n' }, { 'src/price.js': '2\n' }, { conf: { perTest: 2 } });
    assert.match(r.out, /Left to CI: test\/price\.test\.js \(over 2 s\)/);
    spawnSync(process.execPath, [CLI, 'check'], { cwd: r.d, env });
    const l = JSON.parse(readFileSync(join(r.d, '.git', 'make-no-deployment-mistakes', 'ledger.json'), 'utf8'));
    assert.ok(l.tests['test/price.test.js'].slow);
  });
  it('can be turned off', () => {
    const r = work(PRICE, { 'src/price.js': 'export const price = (n) => n * 21;\n' }, { conf: { look: false } });
    assert.equal(r.code, 0); assert.match(r.out, /NOTHING WAS TESTED/);
  });
  it('knows a file\'s neighbours from a new folder\'s', () => {
    const s = shelves(['g/ants/a.js', 'g/bees/a.js', 'g/cats/a.js', 'g/read.md']);
    assert.deepEqual(neighbours('g/dogs/src/a.js', s), { path: 'g/dogs', name: 'dogs', names: ['ants', 'bees', 'cats'] });
    assert.deepEqual(neighbours('g/more.md', s), { path: 'g/more.md', name: 'more', names: ['read'] });
  });
  it('takes no quote from a line that says something must be absent, nor a bare path', () => {
    assert.deepEqual(quoted("assert.ok(t.includes('the door is open'));\nassert.doesNotMatch(t, /the old word here/);\nread('src/some/file.js');").map((q) => q.show), ['the door is open']);
  });
});
