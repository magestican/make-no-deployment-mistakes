import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pay } from '../../src/sandbox.js';

test('checkout, FR: 4 x cap by card', async () => {
  const paid = await pay([{ id: 'cap', count: 4 }], 'card');
  assert.equal(paid.total, 6090);
});
