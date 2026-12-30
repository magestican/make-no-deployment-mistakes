import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, CH: 4 x mug by invoice', async () => {
  const paid = await pay([{ id: 'mug', count: 4 }], 'invoice');
  assert.equal(paid.total, 5900);
});
