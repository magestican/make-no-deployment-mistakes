import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, NZ: 6 x mug by card', async () => {
  const paid = await pay([{ id: 'mug', count: 6 }], 'card');
  assert.equal(paid.total, 7308);
});
