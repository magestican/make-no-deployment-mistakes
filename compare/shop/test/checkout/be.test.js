import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, BE: 1 x cap by transfer', async () => {
  const paid = await pay([{ id: 'cap', count: 1 }], 'transfer');
  assert.equal(paid.total, 2400);
});
