import assert from 'node:assert/strict';
import { test } from 'node:test';
import { order } from '../src/order.js';

test('goods, shipping and fee make the total', () => {
  const o = order([{ id: 'shirt', count: 1 }, { id: 'mug', count: 1 }], 'card');
  assert.deepEqual([o.goods, o.shipping, o.fee, o.total], [3200, 900, 62, 4162]);
});
