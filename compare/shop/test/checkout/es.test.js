import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, ES: 1 x tote by transfer', async () => {
  const paid = await pay([{ id: 'tote', count: 1 }], 'transfer');
  assert.equal(paid.total, 1700);
});
