import { money } from './money.js';
import { products } from './products.js';

/** The product feed the price comparison sites read. */
export const feed = () => ['id,title,price', ...Object.entries(products).map(([id, p]) => `${id},${p.name},${money(p.cents)}`)].join('\n');
