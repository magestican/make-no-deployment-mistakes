// Which tests stand nearest to a change, in a repo nothing was ever learned about. It reads git only; nothing here runs the repo's code.
// Replayed on 66 old red runs, which tests were mended most often, which read the whole repo and which share words with the change
// did not find more reds than names alone; the files that use a changed one found two more (13 of 64), and a second step through them none. Nor did warnings about the change itself: right once, wrong on every fifth green commit.
const TEST = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec|mutate)\.[cm]?[jt]sx?$|(^|\/)(test_[^/]+|[^/]+_test|mutate[^/]*)\.(py|[cm]?js)$/;
const RUNS = /[._-](test|spec)\.[cm]?[jt]sx?$|(^|\/)(test_[^/]+|[^/]+_test)\.py$/;
/** Where git looks for tests; `canRun` decides. */
const TESTS = [':(glob)**/*test*', ':(glob)**/*spec*'];
/** Where git looks for the code that uses a changed file. */
const SOURCES = ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'py'].map((e) => `:(glob)**/*.${e}`);
/** Files that tell what happened, or that a program writes: a test that names one is not about it. */
const HISTORY = /(^|\/)(changelog|backlog|history|package-lock|yarn\.lock|pnpm-lock|codemap)[^/]*$|\.(log|lock|map|svg|jsonl)$|(^|\/)(node_modules|dist|vendor)\//i;
/** A test that starts a browser or a whole build belongs to CI, not to the seconds before a push. */
export const HEAVY = /(?:from|import|require)\s*\(?\s*['"][^'"]*(?:playwright|puppeteer|selenium|webdriver|testcontainers)[^'"]*['"]|from (?:playwright|selenium)/;
const base = (f) => f.split('/').at(-1);
const stem = (f) => base(f).replace(/\.[^.]+$/, '');
const folder = (f) => f.split('/').slice(0, -1).join('/');

export const isTest = (f) => TEST.test(f);
export const canRun = (f) => RUNS.test(f);

/**
 * Look at what changed since `from`: up to the commit `to`, or up to the files as they are when `to` is empty.
 * `git(args)` gives { code, out }. Three git calls whatever the size of the change, five when few tests name it. Returns the changed files and the tests nearest to them.
 */
export async function look({ git, from, to = '', max = 12 }) {
  const lines = async (args) => (await git(['-c', 'core.quotePath=false', ...args])).out.split(/\r?\n/).filter(Boolean);
  const at = (l) => (to ? l.slice(to.length + 1) : l);
  const rows = (await lines(['diff', '--name-status', '--find-renames', ...(to ? [from, to] : [from])])).map((l) => l.split('\t'));
  const changed = rows.filter(([k]) => k[0] !== 'D').map((r) => r.at(-1));
  if (!rows.length) return { changed, near: [] };

  const words = new Map(); // what a test calls a changed file -> the files
  for (const [, f, g] of rows) {
    if (HISTORY.test(f) || isTest(f)) continue;
    const w = f.endsWith('.py') && stem(f) !== '__init__' ? stem(f) : base(f);
    if (w.length >= 5) words.set(w, [...(words.get(w) ?? []), g ?? f]);
  }
  const asked = [...words.keys()].slice(0, 80);
  /** Which files hold these words: [file, word]. */
  const holding = async (asked, where) => (asked.length ? await lines(['grep', '-o', '-I', '-w', '-F', ...asked.flatMap((w) => ['-e', w]), ...(to ? [to] : []), '--', ...where]) : []).map((l) => { const t = at(l); const i = t.indexOf(':'); return [t.slice(0, i), t.slice(i + 1)]; });
  const [tree, naming] = await Promise.all([lines(to ? ['ls-tree', '-r', '--name-only', to] : ['ls-files']), holding(asked, TESTS)]);

  const near = new Map(); // test -> how far, smaller is nearer
  const want = (t, n) => { if (canRun(t)) near.set(t, Math.min(n, near.get(t) ?? Infinity)); };
  for (const f of changed) want(f, 0);
  const own = new Set(changed.filter((f) => !isTest(f)).map(stem));
  for (const t of tree) if (canRun(t) && own.has(stem(t).replace(/[._-](test|spec)$|^test_|_test$/g, ''))) want(t, 0.7);
  const count = new Map(); for (const f of tree) count.set(base(f), (count.get(base(f)) ?? 0) + 1);
  // twenty games have an audio.js: then a test means the one beside or under it
  const means = (t, f) => (count.get(base(f)) ?? 1) < 2 || [folder(f), folder(folder(f))].some((d) => d && t.startsWith(`${d}/`));
  const wantNaming = (rows, words, far) => {
    const by = new Map();
    for (const [t, w] of rows) by.set(w, (by.get(w) ?? new Set()).add(t));
    for (const [w, tests] of by) for (const f of words.get(w) ?? []) {
      const about = [...tests].filter((t) => means(t, f));
      for (const t of about) want(t, far + about.length); // named by forty tests, it says little about each
    }
  };
  wantNaming(naming, words, 1);
  if (near.size < max) { // room left: prices.js is used by cart.js, and test/cart.test.js names only that one
    const users = new Map();
    for (const [u, w] of await holding(asked, SOURCES)) {
      if (isTest(u) || HISTORY.test(u) || changed.includes(u) || !words.get(w)?.some((f) => means(u, f))) continue;
      const n = u.endsWith('.py') ? stem(u) : base(u);
      if (n.length >= 5) users.set(n, new Set(users.get(n)).add(u));
    }
    wantNaming(await holding([...users.keys()].slice(0, 80), TESTS), { get: (w) => [...users.get(w) ?? []] }, 1000);
  }
  const there = new Set(tree);
  return { changed, near: [...near].filter(([t]) => there.has(t)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).slice(0, max).map(([t]) => t) };
}

const BY_NAME = /\b(?:gh|glab|tea)(?:\.exe)?["']?\s+(?:(?:-R|--repo)[ =]\S+\s+)?(?:mr|prs?|pulls?)\s+(?:create|new|ready|merge)\b/i;
const BY_API = /\b(?:curl(?:\.exe)?|(?:gh|glab)(?:\.exe)?\s+api|irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\s.*\/(?:merge_requests|pulls)(?:\/\d+\/merge)?(?=["'\s?]|$)/i;
const WRITES = /\s(?:(?:-X\s*|--request[ =]|--method[ =]|-Method\s+)["']?(?:POST|PUT)\b|(?:-d|--data(?:-\w+)?|--json|-f|-F|--field|--raw-field|--input|-Body)[ =])/i;
const READS = /\s(?:(?:-X\s*|--request[ =]|--method[ =]|-Method\s+)["']?GET\b|(?:-G|--get)\s)/;
/** Does this command line open or merge a merge request? By the command of GitHub, GitLab or Gitea, or by a call to their API. A call that only reads does not count. */
export const opensMergeRequest = (line) => line.replace(/[\\`]\r?\n/g, ' ').split(/\s(?:&&|\|\|?)\s|;\s/).some((c) => BY_NAME.test(c) || (BY_API.test(c) && WRITES.test(c) && !READS.test(c)));
