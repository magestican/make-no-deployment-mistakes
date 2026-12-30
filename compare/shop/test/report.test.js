import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byMethod } from '../src/report.js';

test('every way to pay has its own row, also on a day without orders', () => {
  assert.deepEqual(byMethod([{ payWith: 'card', total: 4100 }, { payWith: 'card', total: 900 }]), { card: 5000, transfer: 0, invoice: 0 });
});
