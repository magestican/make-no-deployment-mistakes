// The rules, without any IO: what a red log says, and which tests to run first.
const DAY = 864e5;
export const REMEMBER_MS = 30 * DAY;
/** A run with more red files than this has a broken build under it. It says nothing about single tests. */
export const TOO_MANY = 15;

// a colour code, also the way `gh` prints it: ^[[31m in plain letters
const ANSI = /(?:\x1b|\^\[)\[[0-9;]*m/g;
/** Plain lines: no colours, and without the "job <tab> step <tab> time" that `gh run view --log-failed` puts before each. */
export const plain = (log) => log.replace(ANSI, '').replace(/\r/g, '')
  .replace(/^[^\t\n]*\t[^\t\n]*\t\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, '');

const SEEN = [
  /test at (?:file:\/\/\/?)?((?:[A-Za-z]:)?[^\s:'"]+\.[cm]?[jt]sx?):\d+/g, // node --test, spec reporter
  /^\s*location: '(?:file:\/\/\/?)?((?:[A-Za-z]:)?[^\n':]+\.[cm]?[jt]sx?):\d+/gm, // node --test, TAP
  /^(?:FAILED|ERROR) ([^\s:]+\.py)\b/gm, // pytest
  /^\s*FAIL\s+(?:\|?[\w@/-]+\|?\s+)?([^\s]+\.[cm]?[jt]sx?)\b/gm, // jest, vitest
];
/** The test files a red log names, spelled as the log spells them. */
export function namedIn(log) {
  const text = plain(log);
  const out = new Set();
  for (const re of SEEN) for (const m of text.matchAll(re)) out.add(m[1].replace(/\\/g, '/').replace(/^\.\//, ''));
  return [...out];
}

/** The tracked file a log means: a CI log names /home/runner/work/app/app/test/a.test.js for test/a.test.js. */
export function toTracked(name, tracked) {
  const parts = name.split('/');
  for (let i = 0; i < parts.length; i++) {
    const tail = parts.slice(i).join('/');
    if (tracked.has(tail)) return tail;
  }
  return null;
}

/** The push sends a commit other than the one checked out. An empty head means that git did not say: then ask all the same. */
export const elsewhere = (sent, head) => head !== '' && !sent.includes(head);

/** Red because a machine was slow, full or stopped. Such a run teaches nothing about the code. */
export const machineRed = (log) => /exceeded timeout|timed out after|test timed out|ETIMEDOUT|ENOSPC|no space left|received a shutdown signal|lost communication with the server/i.test(log);
/** The test could not start in this checkout: that says nothing about the code either. */
export const cannotJudge = (out) => /ERR_MODULE_NOT_FOUND|Cannot find package|Cannot find module|ERR_UNKNOWN_FILE_EXTENSION|ModuleNotFoundError|No module named|no tests ran|No test files found|No tests found|file or directory not found/i.test(out);

/** The tests that went red lately, the most often and the newest first. `asleep`: instead the ones that are set aside for three days for being slow. */
export function rank(tests, now, max = 12, asleep = false) {
  const score = (e) => e.red.filter((t) => now - t < REMEMBER_MS).reduce((s, t) => s + 1 / (1 + (now - t) / DAY), 0);
  return Object.entries(tests)
    .filter(([, e]) => score(e) > 0 && !!(e.slow && now - e.slow < 3 * DAY) === asleep)
    .sort((a, b) => score(b[1]) - score(a[1]))
    .slice(0, max).map(([f]) => f);
}

/** The first line a person needs from a red run. */
export function reason(out) {
  const lines = plain(out).split('\n').map((l) => l.trim());
  return (lines.find((l) => /AssertionError|^E\s+\S|Error:|error TS/.test(l)) ?? lines.find((l) => /^(✖|not ok|FAILED)/.test(l)) ?? '').slice(0, 220);
}

/** Forget what is older than the memory. */
export function forget(ledger, now) {
  for (const [f, e] of Object.entries(ledger.tests)) {
    e.red = e.red.filter((t) => now - t < REMEMBER_MS);
    if (now - e.late > 3 * DAY) delete e.late;
    if (!e.red.length && !e.late && !(now - e.slow < 3 * DAY)) delete ledger.tests[f]; // a slow test near a change need never have broken
  }
  ledger.runs = ledger.runs.filter((r) => now - r.at < 2 * REMEMBER_MS);
  return ledger;
}

/** Put one red run into the ledger. Returns the files it taught. */
export function teach(ledger, { id, at, log }, tracked) {
  if (ledger.runs.some((r) => r.id === id)) return [];
  const files = [...new Set(namedIn(log).map((n) => toTracked(n, tracked)).filter(Boolean))];
  ledger.runs.push({ id, at });
  if (machineRed(log) || files.length > TOO_MANY) return [];
  for (const f of files) (ledger.tests[f] ??= { red: [] }).red.push(at);
  return files;
}
