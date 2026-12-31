// Which tests stand near a change, in repos nothing was ever learned about.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startOf } from '../make-no-deployment-mistakes.js';
import { HEAVY, canRun, isTest, look, opensMergeRequest } from '../rules.js';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'make-no-deployment-mistakes.js');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_|^NODE_TEST|^MNDM/.test(k)));
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const head = "import {test} from 'node:test'; import assert from 'node:assert';\n";
const price = (n) => ({ 'src/price.js': `export const price = (n) => n * ${n};\n` });
const PRICE = { ...price(20), 'test/totals.test.js': `${head}import {price} from '../src/price.js'; test('two shirts', () => assert.equal(price(2), 40, 'two shirts cost 40'));\n` };
let base; let n = 0;
const put = (d, files) => { for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), s); } };
/** A repo whose main branch holds `was`. */
function repo(was, conf = {}) {
  const d = join(base, `r${n++}`); cpSync(join(base, 'template'), d, { recursive: true });
  put(d, { 'package.json': '{"type":"module"}', 'make-no-deployment-mistakes.json': JSON.stringify({ perTest: 60, budget: 150, ...conf }), ...was });
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'was'); git(d, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return d;
}
const check = (d, ...a) => new Promise((ok) => { execFile(process.execPath, [CLI, 'check', ...a], { cwd: d, env: { ...env, MNDM_GIT_MS: '90000' } }, (e, a, b) => ok({ code: e ? e.code : 0, out: a + b })); });

describe('the tests near a change', { concurrency: 4 }, () => {
  before(() => {
    base = mkdtempSync(join(tmpdir(), 'make-no-deployment-mistakes-rules-'));
    const t = join(base, 'template'); mkdirSync(t);
    git(t, 'init', '-q', '-b', 'main'); git(t, 'config', 'core.autocrlf', 'true'); // git then warns on stderr about every changed file
  });
  after(() => rmSync(base, { recursive: true, force: true, maxRetries: 25 }));

  it('stops on a first-time red, with nothing learned and nothing committed yet', async () => {
    const d = repo(PRICE); put(d, price(21));
    const r = await check(d);
    assert.equal(r.code, 1, r.out); assert.match(r.out, /test\/totals\.test\.js is red: .*two shirts cost 40/);
  });
  it('says how much it looked at when all is green', async () => {
    const d = repo(PRICE); put(d, { 'src/price.js': 'export const price = (n) => 20 * n;\n' }); git(d, 'commit', '-qam', 'now');
    const r = await check(d);
    assert.equal(r.code, 0, r.out); assert.match(r.out, /1 changed file looked at; 1 of 1 test files ran, green \(1 near the change, 0 that broke here lately\)/);
  });
  it('never calls it ok when it tested nothing', async () => {
    const d = repo({ 'a.txt': 'a\n' }); put(d, { 'a.txt': 'b\n' });
    const r = await check(d);
    assert.equal(r.code, 0, r.out); assert.match(r.out, /NOTHING WAS TESTED\. 1 changed file looked at/); assert.doesNotMatch(r.out, /\bok\b|green/);
  });
  it('leaves a test that drives a browser to CI', async () => {
    const d = repo({ 'src/price.js': '1\n', 'test/page.test.js': "import { chromium } from 'playwright'; // price.js\n" }); put(d, { 'src/price.js': '2\n' });
    const r = await check(d); assert.match(r.out, /NOTHING WAS TESTED/, r.out);
    assert.match('from playwright.sync_api import x', HEAVY); assert.doesNotMatch("import { price } from '../src/price.js'; // no playwright here", HEAVY);
  });
  it('a near test that is slow twice is left alone after that, also when it never broke', async () => {
    const d = repo({ 'src/price.js': '1\n', 'test/price.test.js': 'setInterval(() => {}, 1000);\n' }, { perTest: 2 }); put(d, { 'src/price.js': '2\n' });
    const slow = () => JSON.parse(readFileSync(join(d, '.git', 'make-no-deployment-mistakes', 'ledger.json'), 'utf8')).tests['test/price.test.js'].slow;
    assert.match((await check(d)).out, /NOTHING WAS TESTED\. 1 changed file looked at; 0 of 1 test files ran\. Left to CI: test\/price\.test\.js \(over 2 s\)/); assert.ok(!slow());
    await check(d); assert.ok(slow());
    assert.match((await check(d)).out, /NOTHING WAS TESTED.*; 0 of 1 test files ran\. Left to CI: test\/price\.test\.js \(slow lately\)\.\n/);
  });
  it('takes the time it is given', async () => {
    const d = repo({ 'src/price.js': '1\n', 'test/price.test.js': 'setTimeout(() => {}, 6000);\n' }, { perTest: 2 }); put(d, { 'src/price.js': '2\n' });
    const r = await check(d, '--seconds', '240');
    assert.match(r.out, /1 of 1 test files ran, green/);
  });
  it('can be turned off', async () => {
    const d = repo(PRICE, { look: false }); put(d, price(21));
    const r = await check(d);
    assert.equal(r.code, 0, r.out); assert.match(r.out, /NOTHING WAS TESTED/);
  });

  it('picks the changed test, the one of the same name, and those that name a changed file; the more tests name it, the later', async () => {
    const many = Object.fromEntries(['a', 'b', 'c'].map((x) => [`test/${x}.test.js`, '// common.js\n']));
    const d = repo({ ...many, 'src/common.js': '1\n', 'src/price.js': '1\n', 'src/tax.js': '1\n', 'src/gone.js': '1\n', 'src/old-door.js': 'the door\nis open\n', 'src/shop_cart.py': '1\n', 'CHANGELOG.md': '1\n', 'src/quiet.js': '1\n',
      'test/changed.test.js': '1\n', 'test/tax.test.js': '1\n', 'test/totals.test.js': '// price.js\n', 'test/left.test.js': '// gone.js\n', 'test/hall.test.js': '// old-door.js\n', 'tests/test_total.py': 'import shop_cart\n',
      'test/story.test.js': '// CHANGELOG.md\n', 'test/other.test.js': '// quiet.js\n', 'test/helper.js': '// price.js\n', 'test/removed.test.js': '// price.js\n' });
    put(d, Object.fromEntries(['src/common.js', 'src/price.js', 'src/tax.js', 'src/shop_cart.py', 'CHANGELOG.md', 'test/changed.test.js'].map((f) => [f, `2 ${f}\n`])));
    rmSync(join(d, 'src/gone.js')); rmSync(join(d, 'test/removed.test.js')); renameSync(join(d, 'src/old-door.js'), join(d, 'src/new-door.js'));
    git(d, 'add', '-A'); git(d, 'commit', '-qm', 'now');
    const run = (args) => new Promise((ok) => { execFile('git', args, { cwd: d, env, maxBuffer: 1e8 }, (e, out) => ok({ code: e ? e.code : 0, out })); });
    const want = ['test/changed.test.js', 'test/tax.test.js', 'test/hall.test.js', 'test/left.test.js', 'test/totals.test.js', 'tests/test_total.py', 'test/a.test.js', 'test/b.test.js', 'test/c.test.js'];
    assert.deepEqual((await look({ git: run, from: 'origin/main' })).near, want);
    assert.deepEqual((await look({ git: run, from: 'origin/main', to: 'HEAD' })).near, want); // the same between two commits
    assert.deepEqual((await look({ git: run, from: 'origin/main', max: 2 })).near, want.slice(0, 2));
  });
  it('with an audio.js in every game it asks the test beside the changed one', async () => {
    const games = ['ants', 'bees', 'cats'];
    const answers = { diff: 'M\tgames/ants/src/audio.js', 'ls-files': games.flatMap((g) => [`games/${g}/src/audio.js`, `games/${g}/src/sound.test.js`]).join('\n'), grep: games.map((g) => `games/${g}/src/sound.test.js:audio.js`).join('\n') };
    const r = await look({ git: async (a) => ({ code: 0, out: answers[a[2]] }), from: 'x' });
    assert.deepEqual(r.near, ['games/ants/src/sound.test.js']);
  });
  it('with room left it asks the tests of the files that use a changed one, after those that name it', async () => {
    const d = repo({ 'src/prices.js': '1\n', 'src/basket.js': "import './prices.js'\n", 'src/order.js': "import './basket.js'\n", 'app/vat.py': '1\n', 'app/invoice.py': 'import vat, prices\n', 'app/billing.py': 'from app import taxrate\n', 'app/taxrate.py': '1\n',
      'games/ants/src/audio.js': '1\n', 'games/bees/src/audio.js': '1\n', 'games/bees/src/level.js': "import './audio.js'\n", 'test/level.test.js': '// level.js\n',
      'test/a-basket.test.js': '// basket.js\n', 'test/z-prices.test.js': '// prices.js\n', 'test/order.test.js': '// order.js\n', 'tests/test_bills.py': 'import billing\n' });
    put(d, Object.fromEntries(['src/prices.js', 'app/taxrate.py', 'games/ants/src/audio.js'].map((f) => [f, '2\n']))); git(d, 'commit', '-qam', 'now');
    const run = (args) => new Promise((ok) => { execFile('git', args, { cwd: d, env }, (e, out) => ok({ code: e ? e.code : 0, out })); });
    const want = ['test/z-prices.test.js', 'test/a-basket.test.js', 'tests/test_bills.py'];
    assert.deepEqual((await look({ git: run, from: 'origin/main' })).near, want);
    assert.deepEqual((await look({ git: run, from: 'origin/main', to: 'HEAD' })).near, want);
  });
  it('a git that is too slow is not a repo without a main branch', async () => {
    const answers = { 'for-each-ref': 'origin/main\nforge/main\n', 'merge-base': 'aaa\n', 'rev-list': '1\n' }; let far = 0;
    const r = (slow) => ({ conf: {}, git: async ([a]) => (a === slow ? { code: null, late: true, out: '' } : { code: 0, out: a === 'merge-base' ? `b${far++}\n` : answers[a] }) });
    for (const slow of Object.keys(answers)) await assert.rejects(startOf(r(slow)), /no answer/, slow);
    assert.match(await startOf(r('')), /^b\d+$/);
    assert.equal(await startOf({ conf: {}, git: async () => ({ code: 0, out: '' }) }), '');
  });
  it('knows a test it can run from what only stands among the tests', () => {
    for (const f of ['test/a.test.js', 'src/a.spec.tsx', 'tests/test_a.py', 'pkg/a_test.py']) assert.ok(canRun(f) && isTest(f), f);
    for (const f of ['tests/conftest.py', 'test/helper.js', 'scripts/mutate-a.py']) assert.ok(!canRun(f) && isTest(f), f);
    assert.ok(!isTest('src/contest.js'));
  });
});

describe('a merge request, however it is opened', () => {
  const yes = [
    'gh pr create --fill', 'gh pr new', 'gh pr ready 12', 'gh pr merge 12 --squash', 'gh -R me/shop pr create', 'cd shop && gh pr create', 'url=$(gh pr create --fill)',
    'gh.exe pr create', '"C:/Program Files/GitHub CLI/gh.exe" pr create', 'glab mr create --fill', 'glab mr new', 'glab mr merge 3', 'glab --repo=me/shop mr create', 'tea pr create', 'tea pulls merge 4',
    'gh api repos/me/shop/pulls -f title=x -f head=y', 'gh api -X PUT repos/me/shop/pulls/12/merge', 'glab api --method POST projects/1/merge_requests',
    'curl -d @body.json "https://git.example.com/api/v4/projects/1/merge_requests"', 'curl --json @b.json \\\n  https://api.github.com/repos/me/shop/pulls', "Invoke-RestMethod -Method Post -Uri 'https://git.example.com/api/v1/repos/me/shop/pulls'",
  ];
  for (const c of yes) it(`asks before: ${c.replace(/\s+/g, ' ')}`, () => assert.equal(opensMergeRequest(c), true));
  const no = [
    'gh pr list', 'gh pr view 12', 'gh pr checks', 'glab mr list', 'git merge main', 'npm run create', 'gh repo create shop',
    'gh api repos/me/shop/pulls', 'curl https://git.example.com/api/v4/projects/1/merge_requests?state=opened', 'gh api --method GET repos/me/shop/pulls -f state=open',
    'curl -G -d state=opened https://git.example.com/api/v4/projects/1/merge_requests', 'curl https://api.github.com/repos/me/shop/pulls && git commit -F note.txt',
    'gh api repos/me/shop/pulls/12/comments -f body=thanks', 'echo https://github.com/me/shop/pulls -d x',
  ];
  for (const c of no) it(`lets pass: ${c}`, () => assert.equal(opensMergeRequest(c), false));
});
