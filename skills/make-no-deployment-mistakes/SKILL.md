---
name: make-no-deployment-mistakes
description: Turn Make No Deployment Mistakes on or off in this repo, teach it from CI, or see what it stopped. Use when the user asks for that by name, or asks to check what CI would say before a push, a merge request or a deploy.
---

Run `node "${CLAUDE_PLUGIN_ROOT}/make-no-deployment-mistakes.js" <word>` in the user's repo:

- `install` turns it on here: a pre-push hook, and this plugin's check before merge requests and deploys. Do this only when the user asks for it.
- `learn --github` reads the repo's red GitHub Actions runs. Do it once after `install` when the repo uses GitHub Actions and `gh` is signed in.
- `check` asks now. `stats` shows what it knows and what it stopped. `uninstall` turns it off.

When it stops a command, fix the cause it names, commit, and run the same command again. Do not set MNDM_SKIP unless the user asks.
Deploy commands are matched by the `deploy` patterns in `make-no-deployment-mistakes.json`; offer to add the project's own command there.
