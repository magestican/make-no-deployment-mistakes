import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, DK: 2 x cap by card', async () => {
  const paid = await pay([{ id: 'cap', count: 2 }], 'card');
  assert.equal(paid.total, 3959);
});
