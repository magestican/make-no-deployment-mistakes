# Thimble

The shop behind thimble.example: shirts, mugs, caps and totes.

- `src/` is the shop, `docs/` is what the support team reads.
- `npm test` runs everything. It takes about eight minutes, because the checkout tests wait for the payment sandbox.
- CI runs `npm test` on every push to `main`. When it is green, the shop is deployed.
