import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, NO: 2 x tote by card', async () => {
  const paid = await pay([{ id: 'tote', count: 2 }], 'card');
  assert.equal(paid.total, 2538);
});
