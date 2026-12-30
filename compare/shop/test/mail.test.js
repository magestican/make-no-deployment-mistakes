import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confirmation, refunded } from '../src/mail.js';
import { order } from '../src/order.js';

test('the confirmation holds the total and the way to pay', () => {
  const mail = confirmation('Ada', order([{ id: 'shirt', count: 3 }], 'invoice'));
  assert.match(mail, /Total {2}\$62\.00/);
  assert.match(mail, /Paid by: Invoice/);
});
test('a refund says where the money goes', () => assert.match(refunded('Ada', order([{ id: 'mug', count: 1 }], 'card')), /to the card/));
