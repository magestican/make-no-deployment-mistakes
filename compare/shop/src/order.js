import { subtotal } from './cart.js';
import { method } from './payments/index.js';
import { shipping } from './shipping.js';

export function order(lines, payWith) {
  const goods = subtotal(lines);
  const send = shipping(goods);
  const fee = method(payWith).fee(goods + send);
  return { lines, payWith, goods, shipping: send, fee, total: goods + send + fee };
}
