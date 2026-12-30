import { money } from './money.js';
import { products } from './products.js';

export function receipt(o) {
  const rows = o.lines.map(({ id, count }) => `${count} x ${products[id].name}  ${money(products[id].cents * count)}`);
  return [...rows, `Shipping  ${o.shipping ? money(o.shipping) : 'free'}`, `Fee  ${money(o.fee)}`, `Total  ${money(o.total)}`].join('\n');
}
