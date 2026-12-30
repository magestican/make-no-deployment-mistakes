import { method } from './payments/index.js';
import { receipt } from './receipt.js';

export const confirmation = (name, o) => `Hi ${name},\n\nThank you for your order.\n\n${receipt(o)}\n\nPaid by: ${method(o.payWith).label}\n`;
export const refunded = (name, o) => `Hi ${name},\n\nYour money is on its way to ${method(o.payWith).refundTo}.\n`;
