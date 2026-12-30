import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, IT: 3 x mug by card', async () => {
  const paid = await pay([{ id: 'mug', count: 3 }], 'card');
  assert.equal(paid.total, 4568);
});
