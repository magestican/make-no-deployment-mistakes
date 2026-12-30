# Plain Claude compared with this plugin

**Not run yet.** This folder holds the shop, the prompts and the measuring. The results go here when the runs are done.

- [`shop/`](shop) is a made-up shop with 25 test files. `npm test` takes about eight minutes, because 16 of them wait half a minute for a payment sandbox. That wait is there on purpose: with a suite that takes seconds, everybody runs all of it.
- [`tasks/`](tasks) holds three prompts. Both sides get the same prompt, model, effort and files, three runs each. The plugin is the only difference.
- `node compare/measure.mjs <folder>` plays CI. It runs the whole suite on every commit that was pushed, and asks whether the job itself was done. It needs Node 22 or newer.

What to keep in mind when reading the results:

- The check cannot see everything in this shop. After the price change, a checkout test that takes 30 seconds goes red too, and the check leaves that one to CI.
- While I built this, the check found no test at all near the changed price. The tests only name the files that use it. I changed the check to look one step further, replayed it on my old red runs, and kept it because it found 13 of 64 there instead of 11.
