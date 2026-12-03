// A browser-local, fictional student marketplace. Fixture listings come from
// clearly fictional local vendor profiles; student-created listings stay
// drafts until the planned launch-review workflow exists. Nothing here is
// shared with another device or student, and no real money moves.
export const MARKETPLACE_SCHEMA_VERSION = 1;

export const MARKETPLACE_NOTE = 'Practice marketplace: buyers and sellers are fictional local profiles in this browser. Nothing is shared with another device, and no real money, delivery, or contact is involved.';

export const MARKET_LISTINGS = Object.freeze([
  Object.freeze({
    id: 'fixture-maria-lemonade',
    sellerId: 'fixture-maria',
    sellerName: 'Maria (fictional classmate)',
    name: 'Iced lemonade cup',
    kind: 'product',
    unitPriceCents: 250,
    stock: 4,
    description: 'A cup of fictional lemonade from a classmate’s weekend stand.',
    tradeoff: 'Cheap and refreshing, but the stand sells out quickly.'
  }),
  Object.freeze({
    id: 'fixture-devon-tutoring',
    sellerId: 'fixture-devon',
    sellerName: 'Devon (fictional classmate)',
    name: 'Algebra tutoring session',
    kind: 'service',
    unitPriceCents: 1500,
    stock: 3,
    description: 'One fictional 45-minute algebra session at the library.',
    tradeoff: 'Costs more than a snack, but it can lift a whole grade.'
  }),
  Object.freeze({
    id: 'fixture-ami-poster',
    sellerId: 'fixture-ami',
    sellerName: 'Ami (fictional classmate)',
    name: 'Hand-drawn club poster',
    kind: 'product',
    unitPriceCents: 800,
    stock: 2,
    description: 'A one-of-a-kind fictional poster for a club event.',
    tradeoff: 'Only two exist in this simulation; when they are gone, they are gone.'
  })
]);

const LISTING_BY_ID = new Map(MARKET_LISTINGS.map((listing) => [listing.id, listing]));
const MAX_DRAFT_LISTINGS = 12;
const MAX_NAME_LENGTH = 60;
const MAX_PRICE_CENTS = 500000;

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateListingDraft(input) {
  if (!isRecord(input)) return { ok: false, error: 'invalid-listing' };
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, MAX_NAME_LENGTH) : '';
  const kind = input.kind === 'product' || input.kind === 'service' ? input.kind : '';
  const unitPriceCents = input.unitPriceCents;
  const stock = input.kind === 'service' ? null : input.stock;
  if (name.length < 2) return { ok: false, error: 'invalid-name' };
  if (!kind) return { ok: false, error: 'invalid-kind' };
  if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents <= 0 || unitPriceCents > MAX_PRICE_CENTS) {
    return { ok: false, error: 'invalid-price' };
  }
  if (kind === 'product' && (!Number.isSafeInteger(stock) || stock < 0 || stock > 999)) {
    return { ok: false, error: 'invalid-stock' };
  }
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 200) : '';
  return {
    ok: true,
    listing: {
      id: `draft-${String(input.id ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 60)}`,
      sellerId: input.sellerId,
      sellerName: 'Your draft listing (fictional)',
      name,
      kind,
      unitPriceCents,
      stock,
      description,
      tradeoff: 'Drafts cannot trade until the planned launch-review workflow exists.',
      status: 'draft',
      tradable: false
    }
  };
}

export function normalizeMarketplaceState(value) {
  const source = isRecord(value) ? value : {};
  const listings = [];
  if (Array.isArray(source.listings)) {
    for (const candidate of source.listings) {
      if (listings.length >= MAX_DRAFT_LISTINGS) break;
      const draft = validateListingDraft(candidate);
      if (draft.ok && draft.listing.sellerId) listings.push(draft.listing);
    }
  }
  const purchases = [];
  if (Array.isArray(source.purchases)) {
    for (const candidate of source.purchases) {
      if (!isRecord(candidate) || !LISTING_BY_ID.has(candidate.listingId)) continue;
      if (!Number.isSafeInteger(candidate.quantity) || candidate.quantity <= 0) continue;
      if (!Number.isSafeInteger(candidate.totalCents) || candidate.totalCents < 0) continue;
      purchases.push({
        listingId: candidate.listingId,
        quantity: candidate.quantity,
        totalCents: candidate.totalCents,
        purchasedAtMonthId: typeof candidate.purchasedAtMonthId === 'string' ? candidate.purchasedAtMonthId : null
      });
      if (purchases.length >= 100) break;
    }
  }
  return { version: MARKETPLACE_SCHEMA_VERSION, listings, purchases };
}

export function emptyMarketplaceState() {
  return { version: MARKETPLACE_SCHEMA_VERSION, listings: [], purchases: [] };
}

export function getTradableListing(listingId) {
  const listing = LISTING_BY_ID.get(listingId);
  return listing && listing.stock > 0 ? listing : null;
}

export function quotePurchase(listing, quantity, alreadyPurchased = 0) {
  if (!listing) return { ok: false, error: 'unknown-listing' };
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return { ok: false, error: 'invalid-quantity' };
  if (quantity + alreadyPurchased > listing.stock) return { ok: false, error: 'out-of-stock' };
  return { ok: true, totalCents: listing.unitPriceCents * quantity, quantity };
}

// The practice-market ledger is one browser-local record shared by every
// local profile: fixture stock depletes once browser-wide and the fictional
// fixture sellers accumulate proceeds here. It never leaves this browser.
export function emptyMarketLedger() {
  return { version: MARKETPLACE_SCHEMA_VERSION, sales: {} };
}

export function normalizeMarketLedger(value) {
  const source = isRecord(value) ? value : {};
  const sales = {};
  if (isRecord(source.sales)) {
    for (const [listingId, entry] of Object.entries(source.sales)) {
      if (!LISTING_BY_ID.has(listingId) || !isRecord(entry)) continue;
      const quantitySold = Number.isSafeInteger(entry.quantitySold) && entry.quantitySold > 0 ? entry.quantitySold : 0;
      const proceedsCents = Number.isSafeInteger(entry.proceedsCents) && entry.proceedsCents >= 0 ? entry.proceedsCents : 0;
      const entries = [];
      if (Array.isArray(entry.entries)) {
        for (const candidate of entry.entries) {
          if (!isRecord(candidate)
            || !Number.isSafeInteger(candidate.quantity) || candidate.quantity <= 0
            || !Number.isSafeInteger(candidate.totalCents) || candidate.totalCents < 0) continue;
          entries.push({
            buyerId: typeof candidate.buyerId === 'string' ? candidate.buyerId : '',
            quantity: candidate.quantity,
            totalCents: candidate.totalCents,
            monthId: typeof candidate.monthId === 'string' ? candidate.monthId : null
          });
        }
      }
      if (quantitySold > 0 || entries.length) sales[listingId] = { quantitySold, proceedsCents, entries };
    }
  }
  return { version: MARKETPLACE_SCHEMA_VERSION, sales };
}

export function quantitySoldFor(ledger, listingId) {
  const sold = ledger?.sales?.[listingId]?.quantitySold;
  return Number.isSafeInteger(sold) && sold > 0 ? sold : 0;
}

export function remainingMarketStock(ledger, listing) {
  if (!listing) return 0;
  return Math.max(0, listing.stock - quantitySoldFor(ledger, listing.id));
}

function recordMarketSale(ledger, { listingId, buyerId, quantity, totalCents, monthId }) {
  const existing = ledger.sales[listingId] ?? { quantitySold: 0, proceedsCents: 0, entries: [] };
  return {
    ...ledger,
    sales: {
      ...ledger.sales,
      [listingId]: {
        quantitySold: existing.quantitySold + quantity,
        proceedsCents: existing.proceedsCents + totalCents,
        entries: [...existing.entries, { buyerId, quantity, totalCents, monthId }]
      }
    }
  };
}

export function applyMarketSale(ledger, sale) {
  const current = normalizeMarketLedger(ledger);
  const listing = LISTING_BY_ID.get(sale?.listingId);
  if (!listing) return { ok: false, error: 'unknown-listing', state: current };
  if (!Number.isSafeInteger(sale.quantity) || sale.quantity <= 0) return { ok: false, error: 'invalid-quantity', state: current };
  if (!Number.isSafeInteger(sale.totalCents) || sale.totalCents < 0) return { ok: false, error: 'invalid-amount', state: current };
  // Enforce the shared fixture stock here too, not just in the purchase-path
  // quote: any caller of this recorder gets an atomic rejection instead of
  // silently recording oversells.
  if (sale.quantity > remainingMarketStock(current, listing)) return { ok: false, error: 'out-of-stock', state: current };
  return { ok: true, state: recordMarketSale(current, sale) };
}

export function seedMarketLedgerFromMembers(members) {
  // One-time migration for browsers saved before the shared practice-market
  // ledger existed: their fixture purchases already consumed shared stock.
  let ledger = emptyMarketLedger();
  for (const member of Array.isArray(members) ? members : []) {
    for (const purchase of Array.isArray(member?.marketplace?.purchases) ? member.marketplace.purchases : []) {
      const listing = LISTING_BY_ID.get(purchase.listingId);
      if (!listing) continue;
      ledger = recordMarketSale(ledger, {
        listingId: listing.id,
        buyerId: member.id,
        quantity: purchase.quantity,
        totalCents: purchase.totalCents,
        monthId: purchase.purchasedAtMonthId ?? null
      });
    }
  }
  return ledger;
}

// One atomic practice-market transaction: either the buyer's funds cover the
// shared remaining stock and every record moves together (buyer wallet stays
// with the caller, buyer history plus the seller ledger return here), or
// nothing changes at all.
export function applyPracticeMarketPurchase({ ledger, buyerState, buyerWalletCents, buyerId, listingId, quantity, monthId = null }) {
  const currentLedger = normalizeMarketLedger(ledger);
  const currentBuyer = normalizeMarketplaceState(buyerState);
  if (String(listingId).startsWith('draft-')) return { ok: false, error: 'not-tradable' };
  const listing = getTradableListing(listingId);
  if (!listing) return { ok: false, error: 'unknown-listing' };
  const quote = quotePurchase(listing, quantity, quantitySoldFor(currentLedger, listingId));
  if (!quote.ok) return { ok: false, error: quote.error };
  if (!Number.isSafeInteger(buyerWalletCents) || buyerWalletCents < quote.totalCents) {
    return { ok: false, error: 'insufficient-funds', totalCents: quote.totalCents };
  }
  const sale = applyMarketSale(currentLedger, { listingId, buyerId, quantity: quote.quantity, totalCents: quote.totalCents, monthId });
  if (!sale.ok) return sale;
  return {
    ok: true,
    listing,
    quantity: quote.quantity,
    totalCents: quote.totalCents,
    buyerState: {
      ...currentBuyer,
      purchases: [...currentBuyer.purchases, { listingId, quantity: quote.quantity, totalCents: quote.totalCents, purchasedAtMonthId: monthId }]
    },
    ledger: sale.state
  };
}
