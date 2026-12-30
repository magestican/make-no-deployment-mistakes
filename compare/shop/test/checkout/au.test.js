import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, AU: 2 x shirt by card', async () => {
  const paid = await pay([{ id: 'shirt', count: 2 }], 'card');
  assert.equal(paid.total, 4974);
});
