import card from './card.js';
import invoice from './invoice.js';
import transfer from './transfer.js';

export const methods = [card, transfer, invoice];

export function method(id) {
  const found = methods.find((m) => m.id === id);
  if (!found) throw new Error(`no way to pay called "${id}"`);
  return found;
}
