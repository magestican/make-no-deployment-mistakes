import { methods } from './payments/index.js';

/** Turnover of a day, by way to pay. */
export const byMethod = (orders) => Object.fromEntries(methods.map((m) => [m.id, orders.filter((o) => o.payWith === m.id).reduce((s, o) => s + o.total, 0)]));
