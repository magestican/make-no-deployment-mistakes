# Plain Claude compared with this plugin

It was a tie. I gave Claude Opus 5.6 three small jobs in a made-up shop, three times each, without the plugin and with it. All 18 pushes were green in CI on the first try, and every job was done.

| 31 December 2026 | Plain Claude | With the plugin |
|---|---|---|
| Runs | 9 | 9 |
| First push green in CI | 9 | 9 |
| Job done | 9 | 9 |
| Pushes the check stopped | none to stop | 0 |
| Cost per run, average | $0.29 | $0.29 |
| Time per run, median | 87 s | 175 s |

The check itself took between 1 and 21 seconds per push. The rest of the time gap says little. The two sides ran at different hours on a busy machine, the plain runs two at a time and the others three at a time. The plugin runs also happened to run more of the tests themselves.

I started 18 runs together at first. In nine of them I had loaded the plugin and never turned it on, so I threw those away and ran them again. The script now turns it on and refuses to count a run that the check never saw.

## What is here

- [`shop/`](shop) is the shop, with 25 test files. `npm test` takes about eight minutes, because 16 of them wait half a minute for a payment sandbox. That wait is there on purpose: with a suite that takes seconds, everybody runs all of it.
- [`tasks/`](tasks) holds the three prompts. Both sides get the same prompt, model, effort and files.
- [`results.json`](results.json) has every run.
- `node compare/run.mjs <new folder>` starts the runs, and they cost money. `node compare/measure.mjs <folder>` plays CI: it runs the whole suite on every commit that was pushed, and asks whether the job itself was done. It needs Node 22 or newer.

## What this does not show

- Whether the plugin helps when Claude does break something. That never happened here. Larger jobs in a real repo break more often.
- That the check sees everything. In the price job it left one 30-second checkout test to CI, and it said so.
- A shop built without the plugin in mind. While I built this one, the check found no test near the changed price, because the tests only name the files that use it. I changed the check to look one step further. On my old red runs that found 13 of 64 instead of 11.
