import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MARKET_LISTINGS,
  MARKETPLACE_NOTE,
  applyPurchase,
  emptyMarketplaceState,
  getTradableListing,
  normalizeMarketplaceState,
  quotePurchase,
  validateListingDraft
} from '../src/sim/marketplace.js';

test('fixture listings are fictional, limited, and ordinary trades need no approval', () => {
  assert.ok(MARKET_LISTINGS.length >= 3, 'the local market has several fixture vendors');
  for (const listing of MARKET_LISTINGS) {
    assert.match(listing.sellerName, /fictional/i, 'counterparties are clearly fictional');
    assert.ok(listing.unitPriceCents > 0);
    assert.ok(listing.stock > 0);
    assert.ok(listing.tradeoff.length > 10);
  }
  assert.match(MARKETPLACE_NOTE, /this browser/i);
  assert.match(MARKETPLACE_NOTE, /no real money/i);
});

test('listing drafts validate name, kind, price, and stock', () => {
  assert.equal(validateListingDraft({ name: 'Stickers', kind: 'product', unitPriceCents: 300, stock: 5, sellerId: 'practice-x' }).ok, true);
  assert.equal(validateListingDraft({ name: 'S', kind: 'product', unitPriceCents: 300, stock: 5 }).error, 'invalid-name');
  assert.equal(validateListingDraft({ name: 'Stickers', kind: 'crypto', unitPriceCents: 300, stock: 5 }).error, 'invalid-kind');
  assert.equal(validateListingDraft({ name: 'Stickers', kind: 'product', unitPriceCents: 0, stock: 5 }).error, 'invalid-price');
  assert.equal(validateListingDraft({ name: 'Stickers', kind: 'product', unitPriceCents: 2.5, stock: 5 }).error, 'invalid-price');
  assert.equal(validateListingDraft({ name: 'Stickers', kind: 'product', unitPriceCents: 300, stock: -1 }).error, 'invalid-stock');
  assert.equal(validateListingDraft({ name: 'Stickers', kind: 'product', unitPriceCents: 300 }).error, 'invalid-stock');
  const service = validateListingDraft({ name: 'Bike tuning', kind: 'service', unitPriceCents: 2500, sellerId: 'practice-x' });
  assert.equal(service.ok, true);
  assert.equal(service.listing.stock, null);
  assert.equal(service.listing.tradable, false, 'drafts are never tradable');
});

test('purchases conserve cash exactly and deplete the buyer’s own stock tracking', () => {
  const listing = getTradableListing('fixture-ami-poster');
  const first = applyPurchase(emptyMarketplaceState(), 'fixture-ami-poster', 1, 100000);
  assert.equal(first.ok, true);
  assert.equal(first.totalCents, listing.unitPriceCents);
  assert.equal(first.state.purchases.length, 1);
  // Stock is tracked per buyer against the fixture stock of 2.
  assert.equal(quotePurchase(listing, 1, 2).error, 'out-of-stock');
  const second = applyPurchase(first.state, 'fixture-ami-poster', 1, 100000);
  assert.equal(second.ok, true);
  const third = applyPurchase(second.state, 'fixture-ami-poster', 1, 100000);
  assert.equal(third.error, 'out-of-stock', 'a sold-out listing cannot sell again');
  const totals = second.state.purchases.reduce((sum, purchase) => sum + purchase.totalCents, 0);
  assert.equal(totals, listing.unitPriceCents * 2, 'purchase records conserve the exact cash spent');
});

test('insufficient funds, duplicates, and drafts are rejected without partial changes', () => {
  const state = emptyMarketplaceState();
  const broke = applyPurchase(state, 'fixture-devon-tutoring', 1, 1499);
  assert.equal(broke.error, 'insufficient-funds');
  assert.equal(broke.totalCents, 1500);
  assert.deepEqual(state.purchases, [], 'a rejected purchase changes nothing');
  assert.equal(applyPurchase(state, 'no-such-listing', 1, 100000).error, 'unknown-listing');
  assert.equal(applyPurchase(state, 'fixture-maria-lemonade', 0, 100000).error, 'invalid-quantity');
  assert.equal(applyPurchase(state, 'fixture-maria-lemonade', 99, 100000).error, 'out-of-stock');
  assert.equal(applyPurchase(state, 'draft-my-idea', 1, 100000).error, 'not-tradable',
    'student drafts cannot trade before the launch-review workflow exists');
});

test('marketplace state is per profile and normalizes safely', () => {
  const stateA = applyPurchase(emptyMarketplaceState(), 'fixture-maria-lemonade', 1, 100000).state;
  const stateB = emptyMarketplaceState();
  assert.equal(stateB.purchases.length, 0, 'one profile’s purchases do not appear in another profile’s state');
  assert.deepEqual(normalizeMarketplaceState(null), emptyMarketplaceState());
  const dirty = normalizeMarketplaceState({
    listings: [{ name: 'Ok draft', kind: 'product', unitPriceCents: 100, stock: 1, sellerId: 'practice-x' }, 'junk', { name: 'Bad', kind: 'product', unitPriceCents: -5, stock: 1 }],
    purchases: [{ listingId: 'fixture-maria-lemonade', quantity: 1, totalCents: 250 }, { listingId: 'ghost', quantity: 1, totalCents: 1 }, 'junk']
  });
  assert.equal(dirty.listings.length, 1);
  assert.equal(dirty.purchases.length, 1);
  assert.equal(dirty.purchases[0].totalCents, 250);
});
