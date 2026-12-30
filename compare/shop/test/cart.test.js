import assert from 'node:assert/strict';
import { test } from 'node:test';
import { subtotal } from '../src/cart.js';

test('an empty cart costs nothing', () => assert.equal(subtotal([]), 0));
test('the lines are added up', () => assert.equal(subtotal([{ id: 'mug', count: 2 }, { id: 'tote', count: 1 }]), 3200));
test('we do not sell everything', () => assert.throws(() => subtotal([{ id: 'sofa', count: 1 }]), /sofa/));
