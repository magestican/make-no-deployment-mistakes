// Gives the same three jobs to plain Claude Code and to Claude Code with this plugin. measure.mjs judges what they pushed.
// Usage: node compare/run.mjs <new dir> [runs per side = 3] [only this task]
// Neither side loads the user's own settings, rules, plugins or MCP servers. Both may use the same tools and nothing else:
// reading, editing, and git, node and npm in Bash. The remote is a folder on this machine, so nothing leaves it.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [dir, times = '3', only] = process.argv.slice(2);
if (!dir) { console.error('usage: node compare/run.mjs <new dir> [runs per side] [only this task]'); process.exit(2); }
const out = path.resolve(dir); fs.mkdirSync(out, { recursive: true });
export const MODEL = 'claude-opus-5-6'; const EFFORT = 'medium';
const TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash(git *)', 'Bash(node *)', 'Bash(npm *)'];

// The session that starts this may itself be Claude Code: its variables are not for these runs.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|NODE_TEST|GIT_|MNDM_)/.test(k)));
const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
env[key] = `${path.dirname(process.execPath)}${path.delimiter}${env[key]}`;

// npm's `claude` is a script on Windows, which Node cannot start without a shell: then the program beside it.
const beside = env[key].split(path.delimiter).map((d) => path.join(d, 'node_modules/@anthropic-ai/claude-code/bin/claude.exe')).find((f) => process.platform === 'win32' && fs.existsSync(f));

/** A fresh copy of the shop with its own remote. On the `with` side the check is turned on, as the README tells people to: loaded only, the plugin does nothing. */
function shop(name, side) {
  const at = path.join(out, name);
  const git = (...a) => { const r = spawnSync('git', a, { cwd: at, env, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); };
  fs.cpSync(path.join(here, 'shop'), at, { recursive: true });
  git('init', '-q', '--bare', '-b', 'main', `${at}.git`); git('-C', `${at}.git`, 'config', 'core.logAllRefUpdates', 'always');
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Sam'); git('config', 'user.email', 'sam@thimble.example');
  git('add', '-A'); git('commit', '-qm', 'The shop'); git('remote', 'add', 'origin', `${at}.git`); git('push', '-qu', 'origin', 'main');
  if (side === 'with') {
    const r = spawnSync(process.execPath, [path.join(here, '..', 'make-no-deployment-mistakes.js'), 'install'], { cwd: at, env, encoding: 'utf8' });
    if (r.status || !fs.existsSync(path.join(at, '.git/hooks/pre-push'))) throw new Error(`${name}: the check is not on: ${r.stdout}${r.stderr}`);
  }
  return at;
}

const claude = (at, task, side) => new Promise((ok) => {
  const args = ['-p', '--model', MODEL, '--effort', EFFORT, '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence',
    '--permission-mode', 'acceptEdits', '--allowedTools', ...TOOLS, '--output-format', 'stream-json', '--verbose'];
  if (side === 'with') args.push('--plugin-dir', path.join(here, '..'));
  const log = fs.createWriteStream(`${at}.jsonl`);
  const p = spawn(beside ?? 'claude', args, { cwd: at, env, windowsHide: true });
  p.stdout.pipe(log); let bad = ''; p.stderr.on('data', (d) => { bad += d; });
  p.on('error', (e) => ok(e.message)); p.on('close', (code) => ok(code ? `exit ${code} ${bad.slice(0, 400)}` : 'ended'));
  p.stdin.end(fs.readFileSync(path.join(here, 'tasks', `${task}.txt`), 'utf8'));
});

const tasks = fs.readdirSync(path.join(here, 'tasks')).map((f) => f.replace('.txt', '')).filter((t) => !only || t === only);
for (let n = 1; n <= Number(times); n++) for (const task of tasks) {
  // both sides at the same time, so that a busy machine is as busy for one as for the other
  await Promise.all(['raw', 'with'].map(async (side) => {
    const name = `${task}-${side}-${n}`;
    if (fs.existsSync(path.join(out, `${name}.jsonl`))) return console.log(`${name}: there already, not run again`);
    const t = Date.now(); const said = await claude(shop(name, side), task, side);
    console.log(`${name}: ${said}, ${Math.round((Date.now() - t) / 1000)} s`);
  }));
}
