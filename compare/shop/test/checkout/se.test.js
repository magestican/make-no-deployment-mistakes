import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, SE: 1 x cap by invoice', async () => {
  const paid = await pay([{ id: 'cap', count: 1 }], 'invoice');
  assert.equal(paid.total, 2600);
});
