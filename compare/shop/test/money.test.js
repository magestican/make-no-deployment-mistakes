import assert from 'node:assert/strict';
import { test } from 'node:test';
import { money } from '../src/money.js';

test('cents become a price', () => {
  assert.equal(money(1250), '$12.50');
  assert.equal(money(0), '$0.00');
});
