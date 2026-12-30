import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feed } from '../src/feed.js';

test('the feed lists every product with its price', () => {
  assert.equal(feed(), 'id,title,price\nshirt,Shirt,$20.00\nmug,Mug,$12.00\ncap,Cap,$15.00\ntote,Tote bag,$8.00');
});
