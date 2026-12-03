import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MARKET_LISTINGS,
  MARKETPLACE_NOTE,
  applyMarketSale,
  applyPracticeMarketPurchase,
  emptyMarketLedger,
  emptyMarketplaceState,
  getTradableListing,
  normalizeMarketLedger,
  normalizeMarketplaceState,
  quantitySoldFor,
  quotePurchase,
  remainingMarketStock,
  seedMarketLedgerFromMembers,
  validateListingDraft
} from '../src/sim/marketplace.js';

function purchaseInput(overrides = {}) {
  return {
    ledger: emptyMarketLedger(),
    buyerState: emptyMarketplaceState(),
    buyerWalletCents: 100000,
    buyerId: 'test-student',
    listingId: 'fixture-ami-poster',
    quantity: 1,
    monthId: '2026-01',
    ...overrides
  };
}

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

test('a successful practice-market sale moves buyer history and seller proceeds together', () => {
  const listing = getTradableListing('fixture-ami-poster');
  const input = purchaseInput();
  const result = applyPracticeMarketPurchase(input);
  assert.equal(result.ok, true);
  assert.equal(result.totalCents, listing.unitPriceCents);
  assert.equal(result.buyerState.purchases.length, 1);
  assert.deepEqual(result.buyerState.purchases[0], {
    listingId: 'fixture-ami-poster', quantity: 1, totalCents: listing.unitPriceCents, purchasedAtMonthId: '2026-01'
  });
  const sale = result.ledger.sales['fixture-ami-poster'];
  assert.equal(sale.quantitySold, 1, 'the shared ledger depletes fixture stock once browser-wide');
  assert.equal(sale.proceedsCents, listing.unitPriceCents, 'the fictional seller is credited the exact amount');
  assert.deepEqual(sale.entries[0], { buyerId: 'test-student', quantity: 1, totalCents: listing.unitPriceCents, monthId: '2026-01' });
  assert.equal(remainingMarketStock(result.ledger, listing), listing.stock - 1);
});

test('fixture stock is shared across local practice profiles', () => {
  const listing = getTradableListing('fixture-ami-poster');
  let ledger = emptyMarketLedger();
  let buyerA = emptyMarketplaceState();
  let buyerB = emptyMarketplaceState();

  const first = applyPracticeMarketPurchase(purchaseInput({ ledger, buyerState: buyerA, buyerId: 'test-student' }));
  assert.equal(first.ok, true);
  ledger = first.ledger;
  buyerA = first.buyerState;

  const second = applyPracticeMarketPurchase(purchaseInput({ ledger, buyerState: buyerB, buyerId: 'sample-jordan' }));
  assert.equal(second.ok, true, 'the second local profile can buy while stock remains');
  ledger = second.ledger;
  buyerB = second.buyerState;

  const third = applyPracticeMarketPurchase(purchaseInput({ ledger, buyerState: emptyMarketplaceState(), buyerId: 'sample-riley' }));
  assert.equal(third.error, 'out-of-stock', 'no local profile can buy past the shared fixture stock');
  assert.equal(remainingMarketStock(ledger, listing), 0);
  assert.equal(buyerA.purchases.length, 1);
  assert.equal(buyerB.purchases.length, 1);
  assert.equal(quantitySoldFor(ledger, 'fixture-ami-poster'), 2);
  assert.equal(ledger.sales['fixture-ami-poster'].proceedsCents, listing.unitPriceCents * 2);
});

test('insufficient funds, duplicate submissions past stock, and drafts are rejected without partial changes', () => {
  const input = purchaseInput({ listingId: 'fixture-devon-tutoring', buyerWalletCents: 1499 });
  const broke = applyPracticeMarketPurchase(input);
  assert.equal(broke.error, 'insufficient-funds');
  assert.equal(broke.totalCents, 1500);
  assert.deepEqual(input.ledger, emptyMarketLedger(), 'a rejected purchase changes no market records');
  assert.deepEqual(input.buyerState, emptyMarketplaceState(), 'a rejected purchase changes no buyer records');

  // The same submission repeated past the remaining stock changes nothing.
  const poster = purchaseInput({ quantity: 2 });
  const sold = applyPracticeMarketPurchase(poster);
  assert.equal(sold.ok, true);
  const repeat = applyPracticeMarketPurchase({
    ...poster, ledger: sold.ledger, buyerState: sold.buyerState, buyerWalletCents: 100000 - sold.totalCents
  });
  assert.equal(repeat.error, 'out-of-stock');
  assert.equal(quantitySoldFor(sold.ledger, 'fixture-ami-poster'), 2, 'the duplicate submission moved no stock');

  assert.equal(applyPracticeMarketPurchase(purchaseInput({ listingId: 'no-such-listing' })).error, 'unknown-listing');
  assert.equal(applyPracticeMarketPurchase(purchaseInput({ quantity: 0 })).error, 'invalid-quantity');
  assert.equal(applyPracticeMarketPurchase(purchaseInput({ quantity: 99 })).error, 'out-of-stock');
  assert.equal(applyPracticeMarketPurchase(purchaseInput({ listingId: 'draft-my-idea' })).error, 'not-tradable',
    'student drafts cannot trade before the launch-review workflow exists');
});

test('the practice-market ledger normalizes safely and migrates older per-profile purchases', () => {
  assert.deepEqual(normalizeMarketLedger(null), emptyMarketLedger());
  const dirty = normalizeMarketLedger({
    sales: {
      'fixture-maria-lemonade': {
        quantitySold: 2, proceedsCents: 500,
        entries: [{ buyerId: 'test-student', quantity: 1, totalCents: 250, monthId: '2026-01' }, 'junk', { buyerId: 'x', quantity: -1, totalCents: 5 }]
      },
      'ghost-listing': { quantitySold: 5, proceedsCents: 100, entries: [] },
      broken: 'nope'
    }
  });
  assert.deepEqual(Object.keys(dirty.sales), ['fixture-maria-lemonade']);
  assert.equal(dirty.sales['fixture-maria-lemonade'].entries.length, 1);

  const legacyMembers = [
    { id: 'test-student', marketplace: { purchases: [{ listingId: 'fixture-maria-lemonade', quantity: 2, totalCents: 500, purchasedAtMonthId: null }] } },
    { id: 'sample-jordan', marketplace: { purchases: [{ listingId: 'fixture-ami-poster', quantity: 1, totalCents: 800 }] } }
  ];
  const seeded = seedMarketLedgerFromMembers(legacyMembers);
  assert.equal(quantitySoldFor(seeded, 'fixture-maria-lemonade'), 2);
  assert.equal(seeded.sales['fixture-maria-lemonade'].proceedsCents, 500);
  assert.equal(quantitySoldFor(seeded, 'fixture-ami-poster'), 1);
  assert.equal(remainingMarketStock(seeded, getTradableListing('fixture-ami-poster')), 1,
    'migrated purchases already consumed shared fixture stock');

  const badSale = applyMarketSale(emptyMarketLedger(), { listingId: 'fixture-maria-lemonade', quantity: 0, totalCents: 250 });
  assert.equal(badSale.error, 'invalid-quantity');
  assert.deepEqual(badSale.state, emptyMarketLedger());

  // The raw sale recorder enforces the shared fixture stock itself, so no
  // future caller can record oversells even without the purchase-path quote.
  const oversold = applyMarketSale(emptyMarketLedger(), { listingId: 'fixture-maria-lemonade', quantity: 5, totalCents: 1250 });
  assert.equal(oversold.error, 'out-of-stock', 'a sale past the fixture stock is rejected');
  assert.deepEqual(oversold.state, emptyMarketLedger(), 'a rejected sale records nothing');
  const partSold = applyMarketSale(emptyMarketLedger(), { listingId: 'fixture-maria-lemonade', buyerId: 'test-student', quantity: 3, totalCents: 750 });
  assert.equal(partSold.ok, true);
  const overAfterPart = applyMarketSale(partSold.state, { listingId: 'fixture-maria-lemonade', quantity: 2, totalCents: 500 });
  assert.equal(overAfterPart.error, 'out-of-stock', 'stock already consumed by earlier sales counts against a new sale');
  assert.equal(quantitySoldFor(overAfterPart.state, 'fixture-maria-lemonade'), 3, 'the rejected sale left the ledger unchanged');
});

test('marketplace state is per profile and normalizes safely', () => {
  const result = applyPracticeMarketPurchase(purchaseInput({ listingId: 'fixture-maria-lemonade' }));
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
