import assert from 'node:assert/strict';
import { test } from 'node:test';
import { order } from '../src/order.js';
import { receipt } from '../src/receipt.js';

test('the receipt shows every line', () => {
  assert.equal(receipt(order([{ id: 'cap', count: 2 }], 'transfer')), '2 x Cap  $30.00\nShipping  $9.00\nFee  $0.00\nTotal  $39.00');
});
