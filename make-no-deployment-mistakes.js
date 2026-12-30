#!/usr/bin/env node
// Make No Deployment Mistakes: before a push, a merge request or a deploy, run the tests nearest to the change
// and those that went red here lately. README.md says why.
// It fails open: a fault in here, or a spent budget, never stops a push. Only a real red does (exit 1).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cannotJudge, closeTo, elsewhere, forget, limitOf, machineRed, namedIn, rank, reason, stoppedIn, teach } from './lib.js';
import { HEAVY, look } from './rules.js';

const SELF = fileURLToPath(import.meta.url);
const HOOK_MARK = '# make-no-deployment-mistakes pre-push hook';
const DEFAULTS = { budget: 60, perTest: 20, max: 12, parallel: 3, github: false, merge: 'warn', base: '', deploy: [], checks: [], runners: [], skip: [], look: true };
const SPEC = '--test-reporter=spec'; // the same words in the reason on every Node
const GIT_MS = Number(process.env.MNDM_GIT_MS) || 15000;
const END_MS = Number(process.env.MNDM_END_MS) || 0; // only for the tests: how long after the list the kill comes
const alive = new Set();

/**
 * Windows has no process group to end at once. Node ends its own children when it exits, but not theirs: this runs on after us, finds
 * them by their parent's number, also when that one is gone, ends the parents first and looks again until nothing of the tree is left.
 * A number that Windows gave to another program since is let be.
 */
const endTree = ({ pid, born }) => `
$seen = @{}; $order = @()
foreach ($round in 1..20) {
  $all = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate)
  $now = @{}; foreach ($x in $all) { $now[[int]$x.ProcessId] = $x.CreationDate }
  if ($round -eq 1) {
    $born = [DateTimeOffset]::FromUnixTimeMilliseconds(${born}).LocalDateTime
    $seen[${pid}] = if ($now[${pid}] -and $now[${pid}] -le $born) { $now[${pid}] } else { $born.AddSeconds(-1) }
    $order = @(${pid})
  }
  do {
    $more = $false
    foreach ($x in $all) {
      $id = [int]$x.ProcessId; $up = [int]$x.ParentProcessId
      if ($seen[$id] -or -not $seen[$up] -or $x.CreationDate -lt $seen[$up]) { continue }
      if ($now[$up] -and $now[$up] -ne $seen[$up]) { continue }
      $seen[$id] = $x.CreationDate; $order += $id; $more = $true
    }
  } while ($more)
  $live = @($order | Where-Object { $now[$_] -and $now[$_] -eq $seen[$_] })
  if (-not $live) { exit }
  if ($round -eq 1) { Start-Sleep -Milliseconds ${END_MS} }
  foreach ($id in $live) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
}`;
// PowerShell started detached has no console, and then does nothing and says exit 0. A Node in between gives it a hidden one.
const HIDDEN = "require('child_process').spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', process.argv[1]], { windowsHide: true, stdio: 'ignore' })";
function end(p) {
  if (process.platform === 'win32') spawn(process.execPath, ['-e', HIDDEN, endTree(p)], { windowsHide: true, detached: true, stdio: 'ignore' }).on('error', () => p.kill()).unref();
  else try { process.kill(-p.pid, 'SIGKILL'); } catch { p.kill('SIGKILL'); }
}
/** The environment for a test: git sets GIT_DIR and others inside a hook, and a test that uses git would hit this repo. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|COMMON_DIR)$/.test(k) && k !== 'NODE_TEST_CONTEXT'));

/** Run a program with a time limit; at the limit its whole tree is ended. */
function run(cmd, args, { cwd, ms, shell = false, echo = false, apart = false }) {
  return new Promise((done) => {
    let out = ''; let err = '';
    const p = spawn(cmd, args, { cwd, shell, windowsHide: true, env: { ...cleanEnv(), MNDM: '1' }, detached: process.platform !== 'win32' && !echo, stdio: [echo ? 'inherit' : 'ignore', 'pipe', 'pipe'] });
    p.born = Date.now();
    const t = ms && setTimeout(() => { end(p); alive.delete(p); done({ code: null, out, err, late: true }); }, Math.max(1, ms));
    alive.add(p);
    p.stdout.on('data', (d) => { out = (out + d).slice(-4e6); if (echo) process.stdout.write(d); });
    // git warns there about line endings, in the middle of its answer: `apart` keeps the two from mixing
    p.stderr.on('data', (d) => { if (apart) err = (err + d).slice(-4e6); else out = (out + d).slice(-4e6); if (echo) process.stderr.write(d); });
    p.on('error', (e) => { alive.delete(p); clearTimeout(t); done({ code: null, out: String(e), err, late: false }); });
    p.on('close', (code) => { alive.delete(p); clearTimeout(t); done({ code, out, err, late: false }); });
  });
}

/** Everything about the repo this is called in. The memory lives in .git: never committed, shared by all worktrees. */
async function repo() {
  // what everything rests on: too slow an answer is said as that, never taken for an empty one
  const must = async (args, cwd) => { const x = await run('git', args, { cwd, ms: GIT_MS, apart: true }); if (x.late) throw new Error('git did not answer in time'); return x; };
  const top = await must(['rev-parse', '--show-toplevel'], process.cwd());
  if (top.code !== 0) throw new Error('not inside a git repository');
  const root = top.out.trim();
  const at = (args, ms) => run('git', args, { cwd: root, ms: ms ?? GIT_MS, apart: true });
  const dir = join(resolve(root, (await must(['rev-parse', '--git-common-dir'], root)).out.trim()), 'make-no-deployment-mistakes');
  const tracked = new Set((await must(['ls-files', '-z'], root)).out.split('\0').filter(Boolean));
  let conf = {};
  const file = join(root, 'make-no-deployment-mistakes.json');
  if (existsSync(file)) {
    try { conf = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`make-no-deployment-mistakes.json is not valid JSON (${e.message})`); }
  }
  return { root, dir, tracked, git: at, conf: { ...DEFAULTS, ...conf } };
}
function load(r) {
  try { return { tests: {}, runs: [], ...JSON.parse(readFileSync(join(r.dir, 'ledger.json'), 'utf8')) }; } catch { return { tests: {}, runs: [] }; }
}
function save(r, ledger) {
  mkdirSync(r.dir, { recursive: true });
  const tmp = join(r.dir, `ledger.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(ledger));
  renameSync(tmp, join(r.dir, 'ledger.json'));
}

/** Read the red runs GitHub Actions had since last time, with the `gh` you are signed in with. */
async function learnGithub(r, ledger, ms, limit = 20) {
  const until = Date.now() + ms;
  const list = await run('gh', ['run', 'list', '--status', 'failure', '--limit', String(limit), '--json', 'databaseId,createdAt'], { cwd: r.root, ms });
  if (list.code !== 0) return { runs: 0, files: [], error: reason(list.out) || list.out.trim().split('\n')[0] || 'gh did not answer in time' };
  const todo = JSON.parse(list.out).filter((x) => !ledger.runs.some((k) => k.id === `gh:${x.databaseId}`));
  const files = new Set(); let i = 0; let runs = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < todo.length && Date.now() < until) {
      const x = todo[i++];
      const log = await run('gh', ['run', 'view', String(x.databaseId), '--log-failed'], { cwd: r.root, ms: until - Date.now() });
      if (log.code !== 0) continue;
      runs++;
      for (const f of teach(ledger, { id: `gh:${x.databaseId}`, at: Date.parse(x.createdAt), log: log.out }, r.tracked)) files.add(f);
    }
  }));
  return { runs, files: [...files] };
}

/** How to run one test file in this repo, or null when make-no-deployment-mistakes does not know. */
function command(r, file) {
  const own = r.conf.runners.find((x) => new RegExp(x.match).test(file));
  if (own) return [own.command[0], own.command.slice(1).map((a) => a.replaceAll('{file}', file))];
  if (file.endsWith('.py')) {
    // a venv is not in git, so a worktree has none: then the one of the main checkout, beside the shared .git
    const venv = [r.root, dirname(dirname(r.dir))].flatMap((d) => ['.venv/Scripts/python.exe', '.venv/bin/python'].map((p) => join(d, p))).find((p) => existsSync(p));
    return [venv ?? (process.platform === 'win32' ? 'python' : 'python3'), ['-m', 'pytest', '-q', '-x', file]];
  }
  const bin = (...p) => { const f = join(r.root, 'node_modules', ...p); return existsSync(f) ? f : null; };
  const vitest = bin('vitest', 'vitest.mjs');
  if (vitest) return [process.execPath, [vitest, 'run', file]];
  const jest = bin('jest', 'bin', 'jest.js');
  if (jest) return [process.execPath, [jest, '--runTestsByPath', file]];
  return /\.[cm]?js$/.test(file) ? [process.execPath, ['--test', SPEC, file]] : null;
}

/** The commit this work left the default branch at: the nearest of the branches it can have come from. '' when there is none. */
export async function startOf(r) {
  // a git that did not answer is not a repo without a main branch
  const git = async (args) => { const x = await r.git(args); if (x.late) throw new Error('no answer'); return x; };
  const refs = (await git(['for-each-ref', '--format=%(refname:short)', 'refs/remotes'])).out.split(/\r?\n/).filter((x) => /^[^/]+\/(main|master|develop|trunk)$/.test(x));
  const from = r.conf.base ? [r.conf.base] : refs;
  const bases = await Promise.all(from.slice(0, 6).map(async (ref) => { const m = await git(['merge-base', ref, 'HEAD']); return m.code === 0 ? m.out.trim() : ''; }));
  const all = [...new Set(bases.filter(Boolean))];
  if (all.length < 2) return all[0] ?? '';
  const far = await Promise.all(all.map(async (b) => { const n = await git(['rev-list', '--count', `${b}..HEAD`]); return n.code === 0 ? Number(n.out) : Infinity; }));
  return all[far.indexOf(Math.min(...far))];
}

/** The files that can set a time limit for vitest or jest. */
const settings = (r) => [...r.tracked].filter((f) => /(^|\/)((vitest|vite|jest)[\w.-]*\.(config|setup)\.\w+|package\.json)$/.test(f) && existsSync(join(r.root, f))).slice(0, 60)
  .map((file) => ({ file, text: readFileSync(join(r.root, file), 'utf8') }));
const secs = (ms) => `${Number((ms / 1000).toFixed(1))} s`;

export async function check(r, say = console.log) {
  const t0 = Date.now();
  const budget = r.conf.budget * 1000;
  const left = () => budget - (Date.now() - t0);
  const ledger = forget(load(r), t0);
  const red = []; const notes = []; const aside = []; let asked = 0; let asleep = []; let whole = false; let short = false; let named = []; let seen = null; let mute = false; let broke = 0;

  // a limit that is too tight is said, never a reason to stop
  const limit = limitOf(settings(r));
  if (limit?.unset.length) notes.push(`tests here are stopped after 5 s, the default nobody chose (${limit.unset.slice(0, 3).join(', ')}). On a busy machine a test can take ten times as long and goes red with nothing wrong: set testTimeout: 60000 there, in vitest hookTimeout too.`);
  const stopped = Object.entries(ledger.limits ?? {}).filter(([f, l]) => r.tracked.has(f) && !(l.ms === 5000 && limit?.ms > 5000));
  for (const [f, l] of stopped) notes.push(`${f} was stopped by its ${secs(l.ms)} limit lately. That says nothing about the code: run it alone without a limit, then give it ten times that, or make it faster.`);

  async function learned() {
    if (r.conf.github) {
      const g = await learnGithub(r, ledger, Math.min(12000, left()));
      if (g.error) notes.push(`could not read GitHub's runs: ${g.error}`);
    }
    const here = (f) => r.tracked.has(f) && existsSync(join(r.root, f)) && !r.conf.skip.some((s) => new RegExp(s).test(f));
    if (r.conf.look) {
      // an answer that did not come is not an empty one
      const git = async (a) => { const x = await r.git(a, Math.max(1000, left() / 2)); if (x.code !== 0 && x.code !== 1) throw new Error('no answer'); return x; };
      try { const from = await startOf(r); if (from) seen = await look({ git, from, max: r.conf.max }); } catch { mute = true; }
    }
    const past = rank(ledger.tests, t0, r.conf.max).filter(here);
    broke = past.length;
    // what the change touches first, then what broke here lately; turn by turn, so that neither pushes the other out
    const near = (seen?.near ?? []).filter(here);
    const nearest = near.filter((f) => !ledger.tests[f]?.slow && !HEAVY.test(readFileSync(join(r.root, f), 'utf8')));
    named = [...new Set(Array.from({ length: r.conf.max }, (_, k) => [nearest[k], past[k]]).flat().filter(Boolean))].slice(0, r.conf.max);
    asleep = [...new Set([...near.filter((f) => ledger.tests[f]?.slow), ...rank(ledger.tests, t0, r.conf.max, true).filter(here)])];
    for (const f of asleep) aside.push(`${f} (slow lately)`);
    let i = 0;
    await Promise.all(Array.from({ length: r.conf.parallel }, async () => {
      while (i < named.length) {
        const f = named[i++];
        let how = command(r, f);
        if (!how) { aside.push(`${f} (no runner for it)`); continue; }
        if (left() < 1500) { short = true; aside.push(`${f} (no time left)`); continue; }
        const go = () => run(how[0], how[1], { cwd: r.root, ms: r.conf.perTest * 1000 });
        let x = await go();
        // no pytest here: many Python repos have only the unittest that comes with it
        if (how[1][1] === 'pytest' && /No module named '?pytest/.test(x.out)) { how = [how[0], ['-m', 'unittest', '-f', f]]; x = await go(); }
        const e = ledger.tests[f] ?? {}; // a test that never broke here is remembered only for being slow
        if (x.late) { // once can be a busy machine; twice in a row is a slow test
          if (e.late) e.slow = Date.now(); else e.late = Date.now();
          ledger.tests[f] ??= { red: [], ...e };
          aside.push(`${f} (over ${r.conf.perTest} s)`);
          continue;
        }
        delete e.late;
        if (x.code === null || cannotJudge(x.out)) { aside.push(`${f} (cannot start here)`); continue; }
        const close = limit && closeTo(x.out, limit.ms);
        if (close) notes.push(`${f}: its slowest test took ${secs(close)} of the ${secs(limit.ms)} it may take. A busy machine will stop it.`);
        if (x.code === 0) { asked++; continue; }
        x = await go(); // red once can be the machine; red twice is the code
        if (x.code === null || (x.code && machineRed(x.out))) { aside.push(`${f} (red once, then the machine was too slow)`); continue; }
        asked++;
        if (x.code) red.push({ what: `${f} is red`, why: reason(x.out), fix: `run it alone: ${[how[0] === process.execPath ? 'node' : how[0], ...how[1].filter((a) => a !== SPEC).map((a) => a.replace(r.root, '.').replace(/\\/g, '/').replace(/^\.\//, ''))].join(' ')}` });
      }
    }));
  }
  async function quick(c) {
    const name = c.name ?? c.run;
    const x = await run(c.run, [], { cwd: r.root, shell: true, ms: r.conf.perTest * 1000 });
    if (x.late) { aside.push(`${name} (over ${r.conf.perTest} s)`); return; }
    if (x.code === null || (x.code && machineRed(x.out))) { aside.push(`${name} (the machine stopped it)`); return; }
    if (x.code) red.push({ what: `${name} is red`, why: reason(x.out), fix: c.fix ?? c.run });
  }
  async function merges() {
    if (r.conf.merge === 'off') return;
    let base = r.conf.base;
    if (!base) base = (await r.git(['rev-parse', '--abbrev-ref', 'origin/HEAD'])).out.trim().split('\n')[0];
    if (!/^[\w./-]+\/[\w./-]+$/.test(base) || (await r.git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`])).code !== 0) return;
    const [remote, ...branch] = base.split('/');
    if (r.conf.merge === 'refuse') await r.git(['fetch', '--quiet', remote, branch.join('/')], Math.min(15000, left()));
    const m = await r.git(['merge-tree', '--write-tree', '--name-only', '--no-messages', base, 'HEAD'], Math.min(15000, left()));
    if (m.code !== 1) return; // 0 = it merges; anything else = a git older than 2.38, nothing known
    const files = m.out.split('\n').slice(1).filter(Boolean).slice(0, 5).join(', ');
    if (r.conf.merge === 'refuse') red.push({ what: `it does not merge with ${base}`, why: files, fix: `git merge ${base}` });
    else notes.push(`it does not merge with ${base}: ${files}`);
  }

  // The budget is hard: a machine that hardly moves must not hold a push.
  let bell;
  await Promise.race([
    Promise.all([learned(), merges(), ...r.conf.checks.map(quick)]).then(() => { whole = true; }),
    new Promise((ok) => { bell = setTimeout(ok, budget); }),
  ]);
  clearTimeout(bell);
  for (const p of alive) end(p);

  const s = Math.max(1, Math.round((Date.now() - t0) / 1000));
  save(r, ledger); // also when time ran out: which test was slow is worth knowing next time
  mkdirSync(r.dir, { recursive: true });
  appendFileSync(join(r.dir, 'checks.jsonl'), `${JSON.stringify({ t: new Date(t0).toISOString(), s, whole, asked, changed: seen?.changed.length ?? null, near: seen?.near.length ?? null, red: red.map((x) => x.what) })}\n`);
  for (const n of notes) say(`make-no-deployment-mistakes note: ${n}`);
  if (red.length) {
    say(`make-no-deployment-mistakes: RED in ${s} s. This would most likely fail in CI too:`);
    for (const x of red) say(`  - ${x.what}${x.why ? `: ${x.why}` : ''}\n    ${x.fix}`);
    return 1;
  }
  const quicks = r.conf.checks.length ? ` and ${r.conf.checks.length} quick check${r.conf.checks.length > 1 ? 's' : ''}` : '';
  const why = mute ? 'git gave no answer, so the change was not looked at' : !seen ? 'no main branch to compare with, so the change was not looked at' : !seen.changed.length ? 'nothing changed against the main branch' : `${seen.changed.length} changed file${seen.changed.length > 1 ? 's' : ''} looked at`;
  const ran = `${asked} of ${named.length + asleep.length} test files ran`;
  const rest = aside.length ? ` Left to CI: ${aside.slice(0, 5).join(', ')}${aside.length > 5 ? ` and ${aside.length - 5} more` : ''}.` : '';
  const none = whole && !named.length && !aside.length ? 'no test stands near it and none is known to have broken here' : ran;
  if (!asked && !quicks) say(`make-no-deployment-mistakes: NOTHING WAS TESTED${whole && !short ? '' : `, it is out of its ${s} s`}. ${why}; ${none}.${rest}`);
  else if (!whole) say(`make-no-deployment-mistakes: out of its ${s} s and nothing red so far. ${why}; ${ran}. Going on.`);
  else if (aside.length) say(`make-no-deployment-mistakes: nothing red in ${s} s, but not everything could be asked. ${why}; ${ran}.${rest}`);
  else say(`make-no-deployment-mistakes: nothing red in ${s} s. ${why}; ${ran}${quicks}, green (${named.length - Math.min(broke, named.length)} near the change, ${Math.min(broke, named.length)} that broke here lately).`);
  return 0;
}

/** Run the command a person typed, as they typed it. Windows needs the shell to find npm.cmd and the like. */
function typed(cmd) {
  const o = { cwd: process.cwd(), echo: true };
  if (cmd.length === 1) return run(cmd[0], [], { ...o, shell: true });
  if (process.platform !== 'win32') return run(cmd[0], cmd.slice(1), o);
  return run(cmd.map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a)).join(' '), [], { ...o, shell: true });
}

/** The Claude Code hook. It acts only in a repo where `install` was run: a repo you just cloned cannot make it run anything. */
async function claudeHook() {
  const x = JSON.parse(await readStdin());
  const line = x.tool_input?.command;
  if (typeof line !== 'string' || !x.cwd) return 0;
  const before = x.hook_event_name === 'PreToolUse';
  const text = !before && typeof x.error === 'string' ? x.error : '';
  if (!before && !namedIn(text).length) return 0;
  process.chdir(x.cwd);
  const r = await repo();
  if (!existsSync(join(r.dir, 'on'))) return 0;
  if (!before) { // a test run that went red teaches
    const ledger = forget(load(r), Date.now());
    teach(ledger, { id: `claude:${x.tool_use_id}`, at: Date.now(), log: text }, r.tracked);
    save(r, ledger);
    return 0;
  }
  // `git push` is not here: the pre-push hook that `install` made asks already
  if (!/\b(gh\s+pr\s+(create|merge|ready)|glab\s+mr\s+(create|merge))\b/.test(line) && !r.conf.deploy.some((d) => new RegExp(d).test(line))) return 0;
  const said = [];
  if (await check(r, (m) => said.push(m)) === 0) return 0;
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `${said.join('\n')}\nFix the cause, commit, then run the same command again.` } }));
  return 0;
}

const readStdin = async () => { const b = []; for await (const d of process.stdin) b.push(d); return Buffer.concat(b).toString('utf8'); };
const say = (runs, files) => console.log(`make-no-deployment-mistakes: read ${runs} red run${runs === 1 ? '' : 's'}, ${files.length ? `learned ${files.join(', ')}` : 'learned no new test'}`);

async function main([verb, ...rest]) {
  if (verb === 'check') {
    if (process.env.MNDM_SKIP) { console.log('make-no-deployment-mistakes: skipped (MNDM_SKIP is set)'); return 0; }
    const r = await repo();
    const more = Number(rest[rest.indexOf('--seconds') + 1]); // a slow machine, or a deploy that is worth the wait
    if (rest.includes('--seconds') && more > 0) { r.conf.budget = more; r.conf.perTest = Math.max(r.conf.perTest, Math.round(more / 3)); }
    if (rest.includes('--hook')) {
      const refs = (await readStdin()).split('\n').map((l) => l.trim().split(/\s+/)).filter((l) => l.length === 4);
      const sent = refs.filter((l) => !/^0+$/.test(l[1])).map((l) => l[1]);
      if (!sent.length) return 0; // only deletes, or nothing new
      const at = await r.git(['rev-parse', 'HEAD']);
      if (elsewhere(sent, at.code === 0 ? at.out.trim() : '')) { console.log('make-no-deployment-mistakes: you push a commit that is not checked out here, so there is nothing to run.'); return 0; }
      if ((await r.git(['status', '--porcelain', '-uno'])).out.trim()) console.log('make-no-deployment-mistakes note: you have uncommitted changes; the tests run on your files as they are.');
    }
    return check(r);
  }
  if (verb === 'learn') {
    const r = await repo();
    const ledger = forget(load(r), Date.now());
    if (rest.includes('--github')) {
      const g = await learnGithub(r, ledger, 120000);
      if (g.error) { console.error(`make-no-deployment-mistakes: ${g.error}`); return 2; }
      save(r, ledger); say(g.runs, g.files); return 0;
    }
    const logs = rest.length && rest[0] !== '-' ? rest.map((f) => readFileSync(f, 'utf8')) : [await readStdin()];
    const files = new Set();
    for (const log of logs) for (const f of teach(ledger, { id: createHash('sha256').update(log).digest('hex').slice(0, 16), at: Date.now(), log }, r.tracked)) files.add(f);
    save(r, ledger); say(logs.length, [...files]);
    for (const { file, ms } of logs.flatMap(stoppedIn)) console.log(`  ${file} was stopped by its ${secs(ms)} limit: that is the limit, not the code`);
    return 0;
  }
  if (verb === 'run') {
    const cmd = rest[0] === '--' ? rest.slice(1) : rest;
    if (!cmd.length) { console.error('make-no-deployment-mistakes run -- <your test command>'); return 2; }
    const r = await repo();
    const x = await typed(cmd);
    if (x.code) { const ledger = forget(load(r), Date.now()); const at = Date.now(); const files = teach(ledger, { id: `run:${at}:${process.pid}`, at, log: x.out }, r.tracked); save(r, ledger); say(1, files); }
    return x.code ?? 1;
  }
  if (verb === 'before') {
    const cmd = rest[0] === '--' ? rest.slice(1) : rest;
    if (!cmd.length) { console.error('make-no-deployment-mistakes before -- <your deploy command>'); return 2; }
    let no = 0;
    try { no = process.env.MNDM_SKIP ? 0 : await check(await repo()); } catch (e) { console.error(`make-no-deployment-mistakes could not look (${e.message}). Going on.`); }
    return no || ((await typed(cmd)).code ?? 1);
  }
  if (verb === 'claude-hook') return claudeHook();
  if (verb === 'install' || verb === 'uninstall') {
    const r = await repo();
    const hooks = (await r.git(['rev-parse', '--git-path', 'hooks'])).out.trim();
    const file = join(isAbsolute(hooks) ? hooks : join(r.root, hooks), 'pre-push');
    const mine = existsSync(file) && readFileSync(file, 'utf8').includes(HOOK_MARK);
    if (verb === 'uninstall') {
      if (mine) rmSync(file);
      rmSync(join(r.dir, 'on'), { force: true });
      console.log(mine ? 'make-no-deployment-mistakes: hook removed. What it learned stays in .git/make-no-deployment-mistakes.' : 'make-no-deployment-mistakes: no hook of mine here.');
      return 0;
    }
    // a copy of its own, so that the hook does not depend on where this was run from (npx cleans its folder)
    const copy = join(r.dir, 'bin', 'make-no-deployment-mistakes.js').replace(/\\/g, '/');
    mkdirSync(dirname(copy), { recursive: true });
    if (resolve(copy) !== resolve(SELF)) for (const f of ['make-no-deployment-mistakes.js', 'lib.js', 'rules.js']) copyFileSync(join(dirname(SELF), f), join(dirname(copy), f));
    writeFileSync(join(dirname(copy), 'package.json'), '{"type":"module"}');
    writeFileSync(join(r.dir, 'on'), '');
    const call = `node "${copy}" check --hook`;
    if (existsSync(file) && !mine) { console.error(`make-no-deployment-mistakes: ${file} exists and is not mine, so I left it alone. Add this line to it:\n  ${call}`); return 2; }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/sh\n${HOOK_MARK}. Skip it once: MNDM_SKIP=1 git push\n[ -f "${copy}" ] || exit 0\nexec ${call}\n`);
    chmodSync(file, 0o755);
    console.log('make-no-deployment-mistakes: on. It runs before every push from this repo. Skip it once with MNDM_SKIP=1 git push.');
    return 0;
  }
  if (verb === 'stats') {
    const r = await repo();
    const ledger = forget(load(r), Date.now());
    const f = join(r.dir, 'checks.jsonl');
    const rows = existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    const secs = rows.map((x) => x.s).sort((a, b) => a - b);
    console.log(`asked ${rows.length} times, stopped ${rows.filter((x) => x.red.length).length}, median ${secs[secs.length >> 1] ?? 0} s`);
    for (const t of rank(ledger.tests, Date.now(), 12)) console.log(`  ${String(ledger.tests[t].red.length).padStart(3)} x red in 30 days  ${t}`);
    return 0;
  }
  console.log(`Make No Deployment Mistakes: run the few tests that went red here lately, before the push, the merge request or the deploy.

  make-no-deployment-mistakes install                 ask before every git push from this repo (uninstall removes it)
  make-no-deployment-mistakes before -- <deploy>      ask, and start your deploy only when nothing is red
  make-no-deployment-mistakes check                   ask now; exit 1 when something is red

  make-no-deployment-mistakes run -- <test command>   run your tests as always, and remember what went red
  make-no-deployment-mistakes learn --github          learn from this repo's red GitHub Actions runs (needs gh)
  make-no-deployment-mistakes learn <log file>        learn from any CI log, or pipe one in
  make-no-deployment-mistakes stats                   what it knows and what it stopped`);
  return verb && !/^(--?h(elp)?|help)$/.test(verb) ? 2 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(SELF)) {
  const verb = process.argv[2];
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(`make-no-deployment-mistakes could not look (${e.message})${verb === 'check' || verb === 'claude-hook' ? '. Going on.' : ''}`);
    process.exit(verb === 'check' || verb === 'claude-hook' ? 0 : 2);
  });
}
