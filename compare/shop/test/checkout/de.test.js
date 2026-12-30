import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, DE: 5 x mug by transfer', async () => {
  const paid = await pay([{ id: 'mug', count: 5 }], 'transfer');
  assert.equal(paid.total, 6000);
});
