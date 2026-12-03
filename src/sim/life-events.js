export const LIFE_EVENTS_SCHEMA_VERSION = 1;

// Fictional, age-appropriate NYC moments. Deltas are invented Orbs, never real
// money, and every event resolves at most once per profile.
export const LIFE_EVENTS = Object.freeze([
  Object.freeze({
    id: 'weekend-market-rules',
    title: 'The weekend market tightens its table rules',
    description: 'A fictional weekend market in your neighborhood now charges for shared tables. A classmate offers to split one with you. This is a learning simulation; no real money changes hands.',
    choices: Object.freeze([
      Object.freeze({
        id: 'share-a-table',
        label: 'Share a table with the classmate',
        tradeoff: 'You split the table fee, and you split the customers too.',
        walletDeltaCents: -2500,
        memo: 'Life event: split a weekend market table with a classmate'
      }),
      Object.freeze({
        id: 'skip-the-market',
        label: 'Skip the market this season',
        tradeoff: 'No fee and no sales; the weekend stays free for studying.',
        walletDeltaCents: 0,
        memo: 'Life event: skipped the weekend market this season'
      })
    ])
  }),
  Object.freeze({
    id: 'flyer-design-request',
    title: 'A bodega owner asks for flyer help',
    description: 'A fictional bodega near your subway stop wants someone to design a sale flyer and offers a small one-time payment.',
    choices: Object.freeze([
      Object.freeze({
        id: 'take-the-gig',
        label: 'Design the flyer this week',
        tradeoff: 'Real work and a real deadline; the payment is small but certain in the simulation.',
        walletDeltaCents: 6000,
        memo: 'Life event: designed a bodega sale flyer'
      }),
      Object.freeze({
        id: 'decline-politely',
        label: 'Decline to protect study time',
        tradeoff: 'No payment, and your week stays predictable.',
        walletDeltaCents: 0,
        memo: 'Life event: declined the flyer gig to protect study time'
      })
    ])
  }),
  Object.freeze({
    id: 'transit-pass-choice',
    title: 'Your subway card needs a decision',
    description: 'Your fictional monthly transit budget comes due, and the simulation shows two ways to pay for the month ahead.',
    choices: Object.freeze([
      Object.freeze({
        id: 'buy-monthly-pass',
        label: 'Buy a discounted monthly pass',
        tradeoff: 'Costs more up front but less overall if you ride daily.',
        walletDeltaCents: -9300,
        memo: 'Life event: bought a fictional monthly transit pass'
      }),
      Object.freeze({
        id: 'pay-per-ride',
        label: 'Keep paying per ride',
        tradeoff: 'Cheaper only if you ride rarely; the simulation charges the typical month.',
        walletDeltaCents: -12700,
        memo: 'Life event: paid per ride for the month'
      })
    ])
  }),
  Object.freeze({
    id: 'cousin-moving-day',
    title: 'A cousin needs help on moving day',
    description: 'A fictional cousin is moving between apartments in Queens and asks for a Saturday of help, with lunch included.',
    choices: Object.freeze([
      Object.freeze({
        id: 'help-and-earn',
        label: 'Help for the day',
        tradeoff: 'A long day of lifting; your cousin chips in a little cash and lunch.',
        walletDeltaCents: 4000,
        memo: 'Life event: helped a cousin move between apartments'
      }),
      Object.freeze({
        id: 'send-well-wishes',
        label: 'Stay home and rest',
        tradeoff: 'No cash, and a free Saturday to yourself.',
        walletDeltaCents: 0,
        memo: 'Life event: rested instead of helping with the move'
      })
    ])
  }),
  Object.freeze({
    id: 'winter-coat-window',
    title: 'The first cold snap arrives',
    description: 'The fictional forecast turns cold and your old coat gives out. The corner shop has one in your size today; a bigger store may discount them next month.',
    choices: Object.freeze([
      Object.freeze({
        id: 'buy-now',
        label: 'Buy the coat today',
        tradeoff: 'Costs more now, but you stay warm all season.',
        walletDeltaCents: -8500,
        memo: 'Life event: bought a winter coat during the first cold snap'
      }),
      Object.freeze({
        id: 'wait-for-sale',
        label: 'Wait for next month’s sale',
        tradeoff: 'The money stays for now; the sale price is not guaranteed in the simulation.',
        walletDeltaCents: 0,
        memo: 'Life event: waited for a winter coat sale'
      })
    ])
  })
]);

const EVENT_IDS = new Set(LIFE_EVENTS.map(({ id }) => id));
const CHOICES_BY_EVENT = new Map(LIFE_EVENTS.map((event) => [event.id, new Set(event.choices.map(({ id }) => id))]));

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// FNV-1a over the profile, month, and resolved history: the same saved state
// always reproduces the same event for tests and reloads.
function hashSeed(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getLifeEventById(eventId) {
  return LIFE_EVENTS.find(({ id }) => id === eventId) ?? null;
}

export function getNextLifeEvent(profileId, monthId, resolvedIds, contextId = '') {
  const resolved = new Set(Array.isArray(resolvedIds) ? resolvedIds : []);
  const available = LIFE_EVENTS.filter(({ id }) => !resolved.has(id));
  if (!available.length || typeof profileId !== 'string' || !profileId || typeof monthId !== 'string' || !monthId) return null;
  // The profile's fictional NYC context (neighborhood interest, borough, or
  // the city-wide layer) joins the seed: the same saved state and context
  // always reproduce the same event, and a different relevant context can
  // surface a different eligible event. It stays fictional profile-setup
  // data — never an address or live market data.
  const context = typeof contextId === 'string' ? contextId : '';
  const seed = `${profileId}|${monthId}|${context}|${[...resolved].sort().join(',')}`;
  return available[hashSeed(seed) % available.length];
}

export function resolveLifeEventChoice(resolvedIds, eventId, choiceId) {
  const resolved = Array.isArray(resolvedIds) ? resolvedIds : [];
  if (!EVENT_IDS.has(eventId)) return { ok: false, error: 'unknown-event' };
  if (!CHOICES_BY_EVENT.get(eventId).has(choiceId)) return { ok: false, error: 'unknown-choice' };
  if (resolved.includes(eventId)) return { ok: false, error: 'already-resolved' };
  const event = getLifeEventById(eventId);
  const choice = event.choices.find(({ id }) => id === choiceId);
  return {
    ok: true,
    eventId,
    resolvedIds: [...resolved, eventId],
    walletDeltaCents: choice.walletDeltaCents,
    memo: choice.memo
  };
}

export function normalizeLifeEventState(value) {
  const source = isRecord(value) ? value : {};
  const resolved = [];
  if (Array.isArray(source.resolved)) {
    for (const candidate of source.resolved) {
      if (typeof candidate === 'string' && EVENT_IDS.has(candidate) && !resolved.includes(candidate)) {
        resolved.push(candidate);
      }
    }
  }
  const lastResolvedMonthId = typeof source.lastResolvedMonthId === 'string' ? source.lastResolvedMonthId : null;
  return { version: LIFE_EVENTS_SCHEMA_VERSION, resolved, lastResolvedMonthId };
}

export function emptyLifeEventState() {
  return { version: LIFE_EVENTS_SCHEMA_VERSION, resolved: [], lastResolvedMonthId: null };
}
