import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, FI: 2 x mug by invoice', async () => {
  const paid = await pay([{ id: 'mug', count: 2 }], 'invoice');
  assert.equal(paid.total, 3500);
});
