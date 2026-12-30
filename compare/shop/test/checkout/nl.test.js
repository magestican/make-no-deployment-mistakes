import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, NL: 3 x cap by transfer', async () => {
  const paid = await pay([{ id: 'cap', count: 3 }], 'transfer');
  assert.equal(paid.total, 5400);
});
