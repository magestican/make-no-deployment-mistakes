import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, AT: 1 x mug by card', async () => {
  const paid = await pay([{ id: 'mug', count: 1 }], 'card');
  assert.equal(paid.total, 2132);
});
