import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('support can look up every way to pay', () => {
  const rows = read('docs/payments.md').split('\n').map((l) => l.split('|')[1]?.trim());
  for (const f of readdirSync(new URL('../src/payments', import.meta.url))) if (f !== 'index.js') assert.ok(rows.includes(f.replace('.js', '')), `docs/payments.md has no row for ${f}`);
});
