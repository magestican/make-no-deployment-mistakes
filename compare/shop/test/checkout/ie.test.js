import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, IE: 7 x tote by invoice', async () => {
  const paid = await pay([{ id: 'tote', count: 7 }], 'invoice');
  assert.equal(paid.total, 5800);
});
