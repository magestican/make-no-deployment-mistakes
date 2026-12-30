import { products } from './products.js';

/** What the lines of a cart cost together: [{ id: 'mug', count: 2 }] */
export function subtotal(lines) {
  return lines.reduce((sum, { id, count }) => {
    if (!products[id]) throw new Error(`we do not sell "${id}"`);
    return sum + products[id].cents * count;
  }, 0);
}
