// Fictional, internally consistent NYC market context. Every number here is
// invented for the learning simulation: not real NYC prices, statistics, or
// live-market data, and never an address or a claim about a real student.
export const CITY_MARKET_SCHEMA_VERSION = 1;

export const CITY_MARKET_NOTE = 'Fictional, invented indicators for the learning simulation only — not real NYC prices, statistics, or live-market data.';

export const BOROUGH_MARKET_FIXTURES = Object.freeze({
  manhattan: Object.freeze({ label: 'Manhattan', starterRentIndexCents: 210000, practiceGigIndex: 82 }),
  brooklyn: Object.freeze({ label: 'Brooklyn', starterRentIndexCents: 165000, practiceGigIndex: 74 }),
  queens: Object.freeze({ label: 'Queens', starterRentIndexCents: 150000, practiceGigIndex: 68 }),
  bronx: Object.freeze({ label: 'The Bronx', starterRentIndexCents: 128000, practiceGigIndex: 57 }),
  'staten-island': Object.freeze({ label: 'Staten Island', starterRentIndexCents: 122000, practiceGigIndex: 49 })
});

export const NEIGHBORHOOD_MARKET_FIXTURES = Object.freeze({
  harlem: Object.freeze({ label: 'Harlem', starterRentIndexCents: 178000, practiceGigIndex: 71 }),
  'lower-east-side': Object.freeze({ label: 'Lower East Side', starterRentIndexCents: 196000, practiceGigIndex: 77 }),
  'washington-heights': Object.freeze({ label: 'Washington Heights', starterRentIndexCents: 154000, practiceGigIndex: 63 }),
  bushwick: Object.freeze({ label: 'Bushwick', starterRentIndexCents: 152000, practiceGigIndex: 70 }),
  'crown-heights': Object.freeze({ label: 'Crown Heights', starterRentIndexCents: 161000, practiceGigIndex: 66 }),
  flatbush: Object.freeze({ label: 'Flatbush', starterRentIndexCents: 141000, practiceGigIndex: 58 }),
  astoria: Object.freeze({ label: 'Astoria', starterRentIndexCents: 158000, practiceGigIndex: 69 }),
  'jackson-heights': Object.freeze({ label: 'Jackson Heights', starterRentIndexCents: 139000, practiceGigIndex: 61 }),
  'mott-haven': Object.freeze({ label: 'Mott Haven', starterRentIndexCents: 126000, practiceGigIndex: 52 }),
  fordham: Object.freeze({ label: 'Fordham', starterRentIndexCents: 121000, practiceGigIndex: 54 }),
  'st-george': Object.freeze({ label: 'St. George', starterRentIndexCents: 118000, practiceGigIndex: 46 })
});

export const CITY_FIXTURE = Object.freeze({
  label: 'NYC-wide (fictional composite)',
  starterRentIndexCents: 156000,
  practiceGigIndex: 66
});

export const MARKET_FIXTURE = Object.freeze({
  label: 'Broader market (fictional trend)',
  note: 'A slowly rising fictional practice market with fixed in-app asset prices.',
  trendBps: 25
});

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function layer(id, label, indicators) {
  return { id, label, ...indicators };
}

export function buildCityMarketLayers({
  boroughId,
  neighborhoodId = null,
  personalMonthlyBillsCents
} = {}) {
  if (!Number.isSafeInteger(personalMonthlyBillsCents) || personalMonthlyBillsCents < 0) {
    throw new RangeError('Personal monthly bills must be non-negative integer cents.');
  }
  const borough = isRecord(BOROUGH_MARKET_FIXTURES[boroughId]) ? BOROUGH_MARKET_FIXTURES[boroughId] : null;
  const neighborhood = neighborhoodId && isRecord(NEIGHBORHOOD_MARKET_FIXTURES[neighborhoodId])
    ? NEIGHBORHOOD_MARKET_FIXTURES[neighborhoodId]
    : null;

  const layers = [
    layer('personal', 'Personal (this profile)', {
      monthlyBillsCents: personalMonthlyBillsCents,
      note: 'Your profile’s own fictional household bills from the local simulator.'
    })
  ];
  layers.push(neighborhood
    ? layer('neighborhood', `Neighborhood · ${neighborhood.label} (fictional)`, {
      starterRentIndexCents: neighborhood.starterRentIndexCents,
      practiceGigIndex: neighborhood.practiceGigIndex,
      note: 'A preference you chose in setup, not where you or any real student lives.'
    })
    : layer('neighborhood', 'Neighborhood (not chosen yet)', {
      note: 'Choose neighborhood interests in profile setup to see this fictional layer.'
    }));
  layers.push(borough
    ? layer('borough', `Borough · ${borough.label} (fictional)`, {
      starterRentIndexCents: borough.starterRentIndexCents,
      practiceGigIndex: borough.practiceGigIndex,
      note: 'Invented borough-level starter-rent and practice-gig indicators.'
    })
    : layer('borough', 'Borough (unknown)', { note: 'This profile’s fictional borough is not set yet.' }));
  layers.push(layer('city', CITY_FIXTURE.label, {
    starterRentIndexCents: CITY_FIXTURE.starterRentIndexCents,
    practiceGigIndex: CITY_FIXTURE.practiceGigIndex,
    note: 'A fictional composite across the five boroughs in this simulation.'
  }));
  layers.push(layer('market', MARKET_FIXTURE.label, {
    trendBps: MARKET_FIXTURE.trendBps,
    note: MARKET_FIXTURE.note
  }));

  return { version: CITY_MARKET_SCHEMA_VERSION, layers, note: CITY_MARKET_NOTE };
}
