import { DEFAULT_GAME_MONTH_ID, isValidGameMonthId, nextGameMonthId } from './monthly-economy.js';

export const FICTIONAL_MARKET_ASSETS = Object.freeze([
  Object.freeze({ symbol: 'ORB', name: 'Orbit Learning Co.', sector: 'Education', description: 'A made-up classroom learning company.' }),
  Object.freeze({ symbol: 'NOVA', name: 'Nova Snacks', sector: 'Food', description: 'A made-up snack company.' }),
  Object.freeze({ symbol: 'MAPL', name: 'Maple Mobility', sector: 'Transport', description: 'A made-up mobility company.' }),
  Object.freeze({ symbol: 'SPRK', name: 'Spark Works', sector: 'Energy', description: 'A made-up classroom energy company.' }),
  Object.freeze({ symbol: 'VITA', name: 'Vital Care Co.', sector: 'Health care', description: 'A made-up health and wellness company.' })
]);

export const DEFAULT_MARKET_QUOTES = Object.freeze([
  Object.freeze({ symbol: 'ORB', price_cents: 1200 }),
  Object.freeze({ symbol: 'NOVA', price_cents: 850 }),
  Object.freeze({ symbol: 'MAPL', price_cents: 1640 }),
  Object.freeze({ symbol: 'SPRK', price_cents: 2125 }),
  Object.freeze({ symbol: 'VITA', price_cents: 1350 })
]);

const MAX_MONTHLY_MOVE_BPS = 450;
const MAX_MARKET_CATCH_UP_MONTHS = 120;
const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const marketSymbols = new Set(FICTIONAL_MARKET_ASSETS.map(({ symbol }) => symbol));

function marketScenario(changeBps) {
  if (changeBps > 0) return 'Practice price moved up';
  if (changeBps < 0) return 'Practice price moved down';
  return 'Opening practice price';
}

function monthOrdinal(monthId) {
  const [year, month] = monthId.split('-').map(Number);
  return year * 12 + month - 1;
}

function safeCentsFromBigInt(value, label) {
  if (value > MAX_SAFE_CENTS || value < -MAX_SAFE_CENTS) {
    throw new RangeError(`${label} is outside the supported local range.`);
  }
  return Number(value);
}

export function createFictionalMarket() {
  return {
    currentMonthId: DEFAULT_GAME_MONTH_ID,
    quotes: DEFAULT_MARKET_QUOTES.map((quote) => ({
      ...quote,
      change_cents: 0,
      change_bps: 0,
      scenario_label: marketScenario(0),
      fixture_revision: 2
    }))
  };
}

export function normalizeFictionalMarket(value) {
  if (!value || !isValidGameMonthId(value.currentMonthId) || !Array.isArray(value.quotes)) {
    return createFictionalMarket();
  }

  const storedQuotes = new Map(value.quotes
    .filter((quote) => quote && marketSymbols.has(quote.symbol))
    .map((quote) => [quote.symbol, quote]));
  return {
    currentMonthId: value.currentMonthId,
    quotes: DEFAULT_MARKET_QUOTES.map((defaultQuote) => {
      const stored = storedQuotes.get(defaultQuote.symbol);
      const priceCents = Number.isSafeInteger(stored?.price_cents) && stored.price_cents > 0
        ? stored.price_cents
        : defaultQuote.price_cents;
      const changeBps = Number.isSafeInteger(stored?.change_bps)
        && Math.abs(stored.change_bps) <= MAX_MONTHLY_MOVE_BPS
        ? stored.change_bps : 0;
      const changeCents = Number.isSafeInteger(stored?.change_cents) ? stored.change_cents : 0;
      return {
        symbol: defaultQuote.symbol,
        price_cents: priceCents,
        change_cents: changeCents,
        change_bps: changeBps,
        scenario_label: marketScenario(changeBps),
        fixture_revision: 2
      };
    })
  };
}

export function getFictionalMonthlyChangeBps(symbol, monthId) {
  if (!marketSymbols.has(symbol)) throw new RangeError('Choose a listed fictional classroom asset.');
  if (!isValidGameMonthId(monthId)) throw new RangeError('Use a valid game month in YYYY-MM format.');

  let hash = 2166136261;
  for (const character of `${symbol}:${monthId}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % (MAX_MONTHLY_MOVE_BPS * 2 + 1) - MAX_MONTHLY_MOVE_BPS;
}

export function advanceFictionalMarket(value, targetMonthId) {
  const initialMarket = normalizeFictionalMarket(value);
  if (!isValidGameMonthId(targetMonthId)) throw new RangeError('Use a valid game month in YYYY-MM format.');
  if (monthOrdinal(targetMonthId) <= monthOrdinal(initialMarket.currentMonthId)) {
    return { market: initialMarket, advanced: false };
  }

  const monthCount = monthOrdinal(targetMonthId) - monthOrdinal(initialMarket.currentMonthId);
  if (monthCount > MAX_MARKET_CATCH_UP_MONTHS) {
    throw new RangeError('The fictional market can catch up by at most 120 game months at a time.');
  }

  let market = initialMarket;
  for (let index = 0; index < monthCount; index += 1) {
    const monthId = nextGameMonthId(market.currentMonthId);
    const quotes = market.quotes.map((quote) => {
      const changeBps = getFictionalMonthlyChangeBps(quote.symbol, monthId);
      const price = (BigInt(quote.price_cents) * BigInt(10000 + changeBps) + 5000n) / 10000n;
      const priceCents = Math.max(1, safeCentsFromBigInt(price, 'Fictional market price'));
      return {
        ...quote,
        price_cents: priceCents,
        change_cents: priceCents - quote.price_cents,
        change_bps: changeBps,
        scenario_label: marketScenario(changeBps)
      };
    });
    market = { currentMonthId: monthId, quotes };
  }

  if (market.currentMonthId !== targetMonthId) {
    throw new RangeError('The fictional market could not reach the requested game month.');
  }
  return { market, advanced: true };
}

export function calculatePositionValueCents(position, quote) {
  if (!Number.isSafeInteger(position?.shares) || position.shares < 1 || position.shares > 1000000) {
    throw new RangeError('A local holding must contain 1 to 1,000,000 whole shares.');
  }
  if (!Number.isSafeInteger(quote?.price_cents) || quote.price_cents < 1) {
    throw new RangeError('The fictional quote is outside the supported local range.');
  }
  return safeCentsFromBigInt(BigInt(position.shares) * BigInt(quote.price_cents), 'Holding value');
}

export function calculatePositionGainLossCents(position, quote) {
  if (!Number.isSafeInteger(position?.cost_basis_cents) || position.cost_basis_cents < 0) {
    throw new RangeError('A local holding needs a non-negative practice cost basis.');
  }
  return calculatePositionValueCents(position, quote) - position.cost_basis_cents;
}

export function calculateRealizedGainLossCents(netProceedsCents, releasedCostBasisCents) {
  if (!Number.isSafeInteger(netProceedsCents) || netProceedsCents < 0
    || !Number.isSafeInteger(releasedCostBasisCents) || releasedCostBasisCents < 0) {
    throw new RangeError('Local sale proceeds and practice cost basis must be valid non-negative amounts.');
  }
  return netProceedsCents - releasedCostBasisCents;
}

export function calculatePortfolioTotalsCents(positions, quotes, realizedGainLossCents = 0) {
  if (!Number.isSafeInteger(realizedGainLossCents)) {
    throw new RangeError('Realized practice gain/loss is outside the supported local range.');
  }
  const quoteBySymbol = new Map((Array.isArray(quotes) ? quotes : [])
    .filter((quote) => quote && marketSymbols.has(quote.symbol))
    .map((quote) => [quote.symbol, quote]));
  let costBasis = 0n;
  let currentValue = 0n;
  for (const position of Array.isArray(positions) ? positions : []) {
    if (!position || !marketSymbols.has(position.symbol)
      || !Number.isSafeInteger(position.shares) || position.shares < 1
      || !Number.isSafeInteger(position.cost_basis_cents) || position.cost_basis_cents < 0) continue;
    const quote = quoteBySymbol.get(position.symbol);
    if (!quote) continue;
    costBasis += BigInt(position.cost_basis_cents);
    currentValue += BigInt(calculatePositionValueCents(position, quote));
  }
  const costBasisCents = safeCentsFromBigInt(costBasis, 'Portfolio practice cost basis');
  const currentValueCents = safeCentsFromBigInt(currentValue, 'Portfolio fictional value');
  const unrealizedGainLossCents = currentValueCents - costBasisCents;
  if (!Number.isSafeInteger(unrealizedGainLossCents)) {
    throw new RangeError('Portfolio practice gain/loss is outside the supported local range.');
  }
  return {
    costBasisCents,
    currentValueCents,
    unrealizedGainLossCents,
    realizedGainLossCents
  };
}
