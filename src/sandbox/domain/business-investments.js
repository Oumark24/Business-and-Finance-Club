// Predefined business investments. Costs are expressed in Orbs at the domain
// boundary and converted by the server to the active integer storage scale.
// There is no client-supplied upgrade editor or arbitrary benefit.
export const VENTURE_INVESTMENT_CATALOG = Object.freeze([
  Object.freeze({
    key: 'capacity',
    name: 'Additional service capacity',
    description: 'Adds five units of daily customer-serving capacity.',
    costOrbs: 500,
    capacityDelta: 5,
    reputationDelta: 0
  }),
  Object.freeze({
    key: 'quality',
    name: 'Quality and reliability improvement',
    description: 'Adds five reputation points through a recorded investment event.',
    costOrbs: 250,
    capacityDelta: 0,
    reputationDelta: 5
  })
]);

export function investmentByKey(key) {
  return VENTURE_INVESTMENT_CATALOG.find((investment) => investment.key === key) ?? null;
}
