<img src=".claude-plugin/icon.png" width="96" alt="">

# Make No Deployment Mistakes

[![Listed in buildwithclaude](https://img.shields.io/badge/listed_in-buildwithclaude-d97757)](https://buildwithclaude.com/plugin/make-no-deployment-mistakes)
[![Listed in awesome-claude-code-toolkit](https://img.shields.io/badge/listed_in-awesome--claude--code--toolkit-8a63d2)](https://github.com/rohitg00/awesome-claude-code-toolkit#ecosystem)
[![Listed on ClaudePluginHub](https://www.claudepluginhub.com/badge/magestican-make-no-deployment-mistakes)](https://www.claudepluginhub.com/plugins/magestican-make-no-deployment-mistakes)

You push. You wait for CI. Twenty minutes later it is red, on a test that has the file you changed in its first line.

Make No Deployment Mistakes runs that test before the push leaves your machine, and the ones that broke here lately. If one is broken, you hear about it first and nothing goes out. It does the same before a merge request and before a deploy.

![Two terminal windows. The first git push is stopped because test/cart.test.js is red: two shirts should cost 40. After the fix, the second push goes through.](docs/push.png)

That is real output from a small example shop, with a few lines left out.

## Compared with plain Claude

![Two terminals side by side for the same job. Plain Claude ran 13 tests and pushed. Claude with the check ran 28 tests, the check ran 6 more test files, and it pushed. Below each one: 9 of 9 first pushes green in CI.](docs/compare.png)

A tie. Claude broke nothing in these small jobs, so there was nothing to stop. It earns its place on the day a push is broken, as in the picture above. [All 18 runs, the prompts and the script](compare).

## Why it works

Tests do not break at random. The one that failed last week is the one most likely to fail today. The next suspects are the tests that name the file you just changed.

I looked at 14 days of my own red runs: 522 deploys and full test runs that failed, on a machine where many coding agents push all day. Together they cost 985 hours of waiting and running. Half of them had a cause that was visible before the run even started.

![Bar chart of 522 red runs by cause. In blue, visible before the run: a test that had already failed that week 114, lint or types 61, a generated file out of date 47, a branch that did not merge or was behind 41. In grey: a test failing for the first time 62, a time limit 49, disk, memory or Docker 13, something else 135.](docs/causes.png)

You do not need the whole test suite to see it coming. Of the red runs that named their failing tests, almost half contained one of the 12 tests at the top of the list.

![Line chart. Running the single most suspicious test first flags 15 percent of the red runs, 3 tests 35 percent, 12 tests 47 percent, 20 tests 48 percent.](docs/first.png)

These numbers come from the logs of one busy machine. I did not run the old commits again, so read them as the most it could have caught there. Your repo will differ, and `stats` shows you your own.

The tests near your change need no memory, so they work from the first push. They find less. In 64 of those red runs I could compare the change with the test that failed, and that test was among the 12 nearest in 13 of them. I also tried warnings about the change itself, such as a new file that a list does not name. They were wrong far more often than right, so I took them out.

## How it works

![Step 1: you push, open a merge request or deploy. Step 2: the tests near your change and the tests that broke here lately run, at most 12 for at most 60 seconds. If one is red twice it stops there. If nothing is red it goes on, and CI still decides.](docs/how.png)

- **It is fast.** It runs at most 12 test files and stops after 60 seconds.
- **It works from the first push.** It runs the tests you changed, the ones with the same name as a changed file, and the ones that mention it. If there is room, it adds the tests of the files that use it.
- **It learns by itself.** It reads failing tests from CI logs, from your own test runs and from Claude Code sessions.
- **It says what it did not test.** When no test ran, the answer is `NOTHING WAS TESTED`, never ok.
- **It does not cry wolf.** A test must fail twice in a row to stop you. Slow machines, full disks and missing packages do not count.
- **It gets out of the way.** If it breaks or runs out of time, your push goes through.
- **It stays on your machine.** It is plain Node with no dependencies, no AI model and no telemetry. Its memory is a small file inside `.git`.

## Install

You need Node 20 or newer. In your repo:

```
npx github:magestican/make-no-deployment-mistakes install
```

From now on it runs before every `git push`. To skip it once, use `MNDM_SKIP=1 git push`.

It gets better with something to remember. If you use GitHub Actions and the `gh` command:

```
npx github:magestican/make-no-deployment-mistakes learn --github
```

With any other CI, hand it a log: `learn build.log`. Or run your tests through it, and it remembers what fails:

```
npx github:magestican/make-no-deployment-mistakes run -- npm test
```

### Before a deploy

Put it in front of your deploy command. The deploy starts only when nothing is red:

```
npx github:magestican/make-no-deployment-mistakes before -- npm run deploy
```

### With Claude Code

Coding agents push often, and each red run sends them round again. The plugin stops the agent before it opens or merges a merge request, or runs your deploy command, and tells it which test to fix. When the agent's own test run fails, it remembers those tests.

```
/plugin marketplace add magestican/make-no-deployment-mistakes
/plugin install make-no-deployment-mistakes@make-no-deployment-mistakes
```

Then ask Claude to turn it on in your repo. It does nothing in a repo where you have not turned it on, so a project you just cloned cannot use it to run anything.

### Before a merge request

A merge request asks other people to look at your work, so a broken test is best found before they do. How it is opened decides who checks it:

| How it is opened | What checks it |
|---|---|
| Claude runs `gh pr`, `glab mr` or `tea pr` to create or merge one | The plugin, before the command runs |
| Claude calls the GitHub, GitLab or Gitea REST API, with `curl` for example | The plugin, before the call |
| A `git push` that also opens one, as GitLab allows | The pre-push hook |
| You click the button on the website | The pre-push hook, earlier, when you pushed the branch |
| Someone who has not installed it | Nothing here. Your CI does |

Say you ask Claude to change a price and open a merge request. It runs `gh pr create`, the plugin runs the tests near the price, and one is red. The command is refused with the name of that test. Claude fixes it, commits and runs the same command again, and this time it goes through.

Looking is free: listing or reading merge requests starts no tests.

## Settings

It works without any. To change something, add `make-no-deployment-mistakes.json` to your repo:

```json
{
  "github": true,
  "checks": [{ "name": "lint", "run": "npm run lint", "fix": "npm run lint -- --fix" }],
  "deploy": ["npm run deploy"],
  "merge": "refuse"
}
```

| Setting | What it does | Without it |
|---|---|---|
| `github` | Reads new red GitHub Actions runs before each check | off |
| `checks` | Quick commands that must pass too, such as lint, types or a generated file | none |
| `deploy` | Patterns for the deploy commands the Claude Code plugin should stop | none |
| `merge` | `refuse` stops a branch that does not merge with the default branch, `warn` mentions it, `off` ignores it | `warn` |
| `base` | The branch to compare with, such as `origin/main` | the nearest main branch of a remote |
| `look` | `false` runs only the tests that broke here lately | `true` |
| `max`, `perTest`, `budget` | Test files per check, seconds per file, seconds in all | 12, 20, 60 |
| `skip` | Patterns for tests to leave to CI | none |
| `runners` | How to run other tests: `[{ "match": "\\.rb$", "command": ["bundle", "exec", "rspec", "{file}"] }]` | see below |

On a slow machine, or before a deploy that is worth the wait, `check --seconds 240` gives it more time once.

It runs test files of node:test, Jest, Vitest and pytest by itself, and of unittest where pytest is not installed. From logs it reads the first four. For another tool you can set a runner, but it cannot read that tool's logs yet.

## What it will not catch

- Most tests that fail for the first time. It runs the ones that name what you changed, and a test that checks the whole repo names nothing.
- A test that takes longer than its 20 seconds, drives a browser, or needs a server that only CI has.
- A change on the main branch that lands while your run is waiting.
- A merge request that a script opens for Claude. The plugin reads the command Claude types, not what a script does inside.

So keep your CI. A green check here means the usual suspects are fine, and CI still has the last word.

## Good to know

- `stats` lists what it knows and how often it stopped you. `uninstall` removes the hook.
- If you already have a pre-push hook, it leaves that alone and prints the one line to add.
- Tests run on your files as they are, including changes you have not committed. It tells you when that is so.
- I tested it on Windows with Node 26 and on Linux with Node 20. Nobody has reported a run on macOS yet.
- I built it with Claude Code. `npm test` runs the tests, and `npm run mutate` plants faults to prove that the tests notice them.

MIT licensed. This is an independent project, not affiliated with Anthropic or GitHub.
