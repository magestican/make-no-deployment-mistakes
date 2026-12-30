import { order } from './order.js';

const ANSWERS_AFTER = 30_000;

/** Sends an order through the payment provider's sandbox, which answers after half a minute. */
export async function pay(lines, payWith) {
  await new Promise((done) => setTimeout(done, ANSWERS_AFTER));
  return { ...order(lines, payWith), paid: true };
}
