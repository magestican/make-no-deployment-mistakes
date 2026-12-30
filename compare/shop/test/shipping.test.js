import assert from 'node:assert/strict';
import { test } from 'node:test';
import { subtotal } from '../src/cart.js';
import { shipping } from '../src/shipping.js';

test('two shirts pay for shipping, three ship free', () => {
  assert.equal(shipping(subtotal([{ id: 'shirt', count: 2 }])), 900);
  assert.equal(shipping(subtotal([{ id: 'shirt', count: 3 }])), 0);
});
