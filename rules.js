// What usually breaks, whatever the repo is. Read from a change alone: nothing has to be learned about a repo first.
// The rules come from real red runs (README, "What it looks for"). All of it reads git and files; nothing here runs the repo's code.
const TEST = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec|mutate)\.[cm]?[jt]sx?$|(^|\/)(test_[^/]+|[^/]+_test|mutate[^/]*)\.(py|[cm]?js)$/;
const RUNS = /[._-](test|spec)\.[cm]?[jt]sx?$|(^|\/)(test_[^/]+|[^/]+_test)\.py$/;
/** Where git looks for tests; `isTest` decides. */
const TESTS = [':(glob)**/*test*', ':(glob)**/*spec*', ':(glob)**/*mutate*', ':(glob)**/tests/**', ':(glob)**/test/**', ':(glob)**/__tests__/**', ':(glob)**/spec/**'];
/** Where words are: pictures and models are never opened. */
const TEXT = 'js mjs cjs jsx ts mts cts tsx svelte vue py json yml yaml toml html css md txt ps1 sh go rs rb java kt cs php swift'.split(' ').map((x) => `*.${x}`);
/** Files that tell what happened, or that a program writes: they name old things on purpose. */
const HISTORY = /(^|\/)(changelog|backlog|history|package-lock|yarn\.lock|pnpm-lock|codemap)[^/]*$|\.(log|lock|map|svg|jsonl)$|(^|\/)(node_modules|dist|vendor)\//i;
/** A program somebody starts by hand is named nowhere. */
const BY_HAND = /(^|\/)(scripts?|tools?|bin|examples?|briefs?|analysis[^/]*)\//i;
/** Plans, notes and reports list what there was on their day. */
const STORY = /(\d{4}|plan|research|review|notes?|report|handover|learnings?)[^/]*\.(md|txt)$|(^|\/)(plans?|research|notes?|reports?|reviews?)\//i;
/** A test that starts a browser or a whole build belongs to CI, not to the seconds before a push. */
export const HEAVY = /(?:from|import|require)\s*\(?\s*['"][^'"]*(?:playwright|puppeteer|selenium|webdriver|testcontainers)[^'"]*['"]|from (?:playwright|selenium)/;
const base = (f) => f.split('/').at(-1);
const stem = (f) => base(f).replace(/\.[^.]+$/, '');
const has = (text, word) => new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text);

export const isTest = (f) => TEST.test(f);
export const canRun = (f) => RUNS.test(f);

/** The words a test looks for: its string literals and regular expressions, without the ones it says must be absent. */
export function quoted(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (line.length > 2000 || /doesNot|not\.to|\bnot in\b|assert not|assertNot|!\s*\w+[.(]|===? ?-1/.test(line)) continue;
    for (const m of line.matchAll(/(?<![\w)\]])'((?:[^'\\]|\\.){12,300})'|"((?:[^"\\]|\\.){12,300})"|`((?:[^`\\]|\\.){12,300})`/g)) {
      const s = (m[1] ?? m[2] ?? m[3]).replace(/\\(['"`\\])/g, '$1');
      if (!s.includes('${') && !/^[\w./-]+\.\w{1,5}$/.test(s)) out.push({ show: s, in: (t) => t.includes(s) }); // a bare path is not a quote of code
    }
    for (const m of line.matchAll(/(?:match\w*\(|test\(|[(,=]\s*)\/((?:[^/\\\n[]|\\.|\[(?:[^\]\\]|\\.)*\]){12,300})\/([a-z]*)/g)) {
      if (/[+*}]\)[+*{]/.test(m[1])) continue; // could take forever
      try { const re = new RegExp(m[1], m[2].replace(/[gy]/g, '')); out.push({ show: `/${m[1]}/`, in: (t) => re.test(t) }); } catch { /* not a regular expression after all */ }
    }
  }
  return out;
}

/** Folder -> what stands in it: files by name, folders with a slash behind. */
export function shelves(files) {
  const all = new Map([['', new Set()]]);
  for (const f of files) {
    const p = f.split('/'); let dir = '';
    p.forEach((x, k) => {
      if (!all.has(dir)) all.set(dir, new Set());
      all.get(dir).add(k < p.length - 1 ? `${x}/` : x);
      dir += `${x}/`;
    });
  }
  return all;
}
/** Things that stand beside a new one in its folder: a new file's neighbours, or a new folder's. */
export function neighbours(file, shelf) {
  const parts = file.split('/');
  let depth = parts.length;
  while (depth > 1 && !shelf.has(parts.slice(0, depth - 1).map((x) => `${x}/`).join(''))) depth--;
  const dir = parts.slice(0, depth - 1).map((x) => `${x}/`).join('');
  const isDir = depth < parts.length;
  const ext = isDir ? '/' : base(file).slice(stem(file).length);
  const names = [...shelf.get(dir)].filter((x) => x.endsWith(ext) && x.endsWith('/') === isDir).map((x) => (isDir ? x.slice(0, -1) : stem(x)));
  return { path: `${dir}${parts[depth - 1]}`, name: isDir ? parts[depth - 1] : stem(file), names: [...new Set(names)].filter((n) => n.length > 3).sort() };
}

/**
 * Look at what changed since `from`: up to the commit `to`, or up to the files as they are when `to` is empty.
 * `git(args)` gives { code, out }, `read(file)` gives a file's text or ''. A handful of git calls whatever the size of the change.
 * Returns the tests that stand nearest to the change, and what a person who knows how these things break would say.
 */
export async function look({ git, read: open, from, to = '', max = 12 }) {
  const opened = new Map();
  const read = (f) => { if (!opened.has(f)) opened.set(f, open(f)); return opened.get(f); };
  const say = []; const near = new Map(); // test -> how near, smaller is nearer
  const want = (t, n) => { if (canRun(t)) near.set(t, Math.min(n, near.get(t) ?? Infinity)); };
  const lines = async (args) => (await git(['-c', 'core.quotePath=false', ...args])).out.split(/\r?\n/).filter(Boolean);
  const range = to ? [from, to] : [from];
  const [names, tree, diff] = await Promise.all([
    lines(['diff', '--name-status', '--find-renames', ...range]),
    lines(to ? ['ls-tree', '-r', '--name-only', to] : ['ls-files']),
    lines(['diff', '-U0', '--no-color', '--no-ext-diff', '--find-renames', '--src-prefix=a/', ...range, '--', ...TEXT]),
  ]);
  const rows = names.map((l) => l.split('\t'));
  const changed = rows.filter(([k]) => k[0] !== 'D').map((r) => r.at(-1));
  if (!rows.length) return { changed, near: [], say };
  const there = new Set(tree); const touched = new Set(changed);
  const fresh = new Set(rows.filter(([k]) => 'AR'.includes(k[0])).map((r) => r.at(-1)));
  const before = [...tree.filter((f) => !fresh.has(f)), ...rows.filter(([k]) => 'DR'.includes(k[0])).map((r) => r[1])];
  const at = (l) => (to ? l.slice(to.length + 1) : l);
  for (const f of changed) want(f, 0);

  // 1. New here, and missing from a list that names its neighbours.
  const added = new Map(); const shelf = shelves(before);
  for (const f of fresh) { const n = neighbours(f, shelf); if (!HISTORY.test(n.path) && n.names.length >= 3 && !n.names.includes(n.name)) added.set(n.path, n); }
  const lists = [...added.values()].slice(0, 5).map(async (n) => {
    const some = [n.names[0], n.names[n.names.length >> 1], n.names.at(-1)];
    const found = await lines(['grep', '-l', '-I', '-F', '--all-match', ...some.flatMap((w) => ['-e', w]), ...(to ? [to] : []), '--', ...TEXT]);
    for (const f of found.map(at).filter((x) => !HISTORY.test(x) && !STORY.test(x)).slice(0, 12)) {
      const text = await read(f);
      const known = n.names.filter((x) => has(text, x)).length;
      if (known < 3 || known < n.names.length * 0.8 || has(text, n.name)) continue;
      say.push({ rule: 'list', file: f, what: `${f} names ${known} of the ${n.names.length} neighbours of ${n.path}, but not the new one` });
      want(f, 1);
    }
  });

  // A new module that no other file names: nothing uses it, or its use was forgotten.
  const alone = async () => {
    const mods = [...fresh].filter((f) => /\.([cm]?[jt]sx?|py)$/.test(f) && !isTest(f) && !BY_HAND.test(f) && stem(f).length >= 5 && !/^(index|main|__init__)$/.test(stem(f)) && rows.some(([k, x]) => k === 'A' && x === f)).slice(0, 40);
    if (!mods.length) return;
    const seen = new Map(mods.map((f) => [stem(f), new Set()]));
    for (const l of await lines(['grep', '-o', '-I', '-w', '-F', ...mods.flatMap((f) => ['-e', stem(f)]), ...(to ? [to] : []), '--', ...TEXT])) {
      const s = at(l); const i = s.indexOf(':'); if (!HISTORY.test(s.slice(0, i))) seen.get(s.slice(i + 1))?.add(s.slice(0, i));
    }
    for (const f of mods) if (![...seen.get(stem(f))].some((x) => x !== f && !isTest(x) && !/\.md$/.test(x))) say.push({ rule: 'alone', file: f, what: `${f} is new and no other file names it: is its import, its registration or its caller missing?` });
  };

  // 2. The tests that name a changed file, and 3. words this change took out that such a test still looks for.
  const gone = new Map(); let now = '';
  for (const l of diff) {
    if (l.startsWith('--- ')) now = l.slice(6);
    else if (l[0] === '-') gone.set(now, `${gone.get(now) ?? ''}${l.slice(1)}\n`);
  }
  const words = new Map(); // what a test calls the file -> the files
  for (const [k, f, g] of rows) {
    if (HISTORY.test(f) || isTest(f)) continue;
    const w = f.endsWith('.py') && stem(f) !== '__init__' ? stem(f) : base(f);
    if (w.length >= 5) words.set(w, [...(words.get(w) ?? []), { old: f, neu: k[0] === 'D' ? '' : g ?? f }]);
  }
  const asked = [...words.keys()].slice(0, 80);
  const named = async () => {
    if (!asked.length) return;
    const by = new Map();
    for (const l of await lines(['grep', '-o', '-I', '-w', '-F', ...asked.flatMap((w) => ['-e', w]), ...(to ? [to] : []), '--', ...TESTS])) {
      const s = at(l); const i = s.indexOf(':'); const t = s.slice(0, i); const w = s.slice(i + 1);
      if (isTest(t)) by.set(w, (by.get(w) ?? new Set()).add(t));
    }
    const count = new Map(); for (const f of tree) count.set(base(f), (count.get(base(f)) ?? 0) + 1);
    const folder = (f) => f.split('/').slice(0, -1).join('/');
    // twenty games have an audio.js: then a test means the one beside or under it
    const means = (t, f) => (count.get(base(f)) ?? 1) < 2 || [folder(f), folder(folder(f))].some((d) => d && t.startsWith(`${d}/`));
    const pairs = [];
    for (const [w, tests] of by) for (const f of words.get(w) ?? []) {
      const about = [...tests].filter((t) => means(t, f.neu || f.old));
      for (const t of about) {
        want(t, 1 + about.length);
        if (about.length <= 30 && !touched.has(t) && gone.has(f.old)) pairs.push([t, f]);
      }
    }
    await Promise.all(pairs.slice(0, 60).map(async ([t, f]) => {
      const [test, neu] = await Promise.all([read(t), f.neu ? read(f.neu) : '']);
      const lost = quoted(test).filter((q) => q.in(gone.get(f.old)) && !q.in(neu));
      if (!lost.length) return;
      say.push({ rule: 'words', file: t, what: `${t} looks for words that this change took out of ${f.old}: ${lost.slice(0, 2).map((q) => JSON.stringify(q.show.slice(0, 90))).join(', ')}` });
      want(t, 0.5);
    }));
  };
  const own = new Set(changed.filter((f) => !isTest(f)).map(stem));
  for (const t of tree) if (canRun(t) && own.has(stem(t).replace(/[._-](test|spec)$|^test_|_test$/g, ''))) want(t, 0.7);
  await Promise.all([...lists, alone(), named()]);
  return { changed, say, near: [...near].filter(([t]) => there.has(t)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).slice(0, max).map(([t]) => t) };
}
