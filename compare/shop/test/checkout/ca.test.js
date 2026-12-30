import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, CA: 3 x tote by card', async () => {
  const paid = await pay([{ id: 'tote', count: 3 }], 'card');
  assert.equal(paid.total, 3350);
});
