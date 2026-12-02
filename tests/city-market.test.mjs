import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOROUGH_MARKET_FIXTURES,
  CITY_FIXTURE,
  NEIGHBORHOOD_MARKET_FIXTURES,
  buildCityMarketLayers
} from '../src/sim/city-market.js';

test('the five geographic layers stay separate and clearly labeled as fictional', () => {
  const { layers, note } = buildCityMarketLayers({
    boroughId: 'brooklyn',
    neighborhoodId: 'bushwick',
    personalMonthlyBillsCents: 125000
  });
  assert.deepEqual(layers.map(({ id }) => id), ['personal', 'neighborhood', 'borough', 'city', 'market']);
  assert.match(note, /fictional/i);
  for (const layer of layers) {
    assert.ok(layer.label.length > 0);
    assert.ok(layer.note.length > 0);
  }
  assert.equal(layers[0].monthlyBillsCents, 125000);
  assert.equal(layers[1].starterRentIndexCents, NEIGHBORHOOD_MARKET_FIXTURES.bushwick.starterRentIndexCents);
  assert.equal(layers[2].starterRentIndexCents, BOROUGH_MARKET_FIXTURES.brooklyn.starterRentIndexCents);
  assert.equal(layers[3].starterRentIndexCents, CITY_FIXTURE.starterRentIndexCents);
  assert.equal(typeof layers[4].trendBps, 'number');
});

test('layers are deterministic and driven by the profile’s own data', () => {
  const args = { boroughId: 'queens', neighborhoodId: 'astoria', personalMonthlyBillsCents: 99000 };
  assert.deepEqual(buildCityMarketLayers(args), buildCityMarketLayers(args));
  const otherProfile = buildCityMarketLayers({ ...args, personalMonthlyBillsCents: 140000 });
  const base = buildCityMarketLayers(args);
  assert.notEqual(otherProfile.layers[0].monthlyBillsCents, base.layers[0].monthlyBillsCents, 'the personal layer follows the profile');
  assert.equal(otherProfile.layers[2].starterRentIndexCents, base.layers[2].starterRentIndexCents, 'borough context is shared, not personal');
});

test('missing or unknown boroughs and neighborhoods degrade without throwing', () => {
  const noNeighborhood = buildCityMarketLayers({ boroughId: 'bronx', personalMonthlyBillsCents: 100000 });
  assert.equal(noNeighborhood.layers[1].id, 'neighborhood');
  assert.match(noNeighborhood.layers[1].note, /setup/i, 'a missing neighborhood layer explains how to fill it');
  assert.equal(noNeighborhood.layers[1].starterRentIndexCents, undefined);

  const unknown = buildCityMarketLayers({ boroughId: 'atlantis', neighborhoodId: 'atlantis-heights', personalMonthlyBillsCents: 1 });
  assert.match(unknown.layers[2].label, /unknown/i);
  assert.equal(unknown.layers[1].starterRentIndexCents, undefined);
  for (const layer of unknown.layers) assert.ok(layer.note.length > 0);
});

test('invalid personal figures are rejected instead of silently shown', () => {
  assert.throws(() => buildCityMarketLayers({ boroughId: 'queens', personalMonthlyBillsCents: -1 }), RangeError);
  assert.throws(() => buildCityMarketLayers({ boroughId: 'queens', personalMonthlyBillsCents: 10.5 }), RangeError);
  assert.throws(() => buildCityMarketLayers({ boroughId: 'queens' }), RangeError);
});
