import assert from 'node:assert/strict';
import test from 'node:test';

import { generateReflectionFeedback } from '../src/sandbox/server/ai-reflection-service.js';

const facts = { availableCash: 100, netWorth: 120, recentActivityCount: 3, residentBackground: 'Queens earner' };
const explanation = 'I think wages and rent explain the change.';

test('reflection fallback is explicitly rules-based and preserves the member explanation', async () => {
  const result = await generateReflectionFeedback({ env: {}, facts, explanation });
  assert.equal(result.provider, 'verified-record-rules');
  assert.equal(result.providerStatus, 'rules_fallback');
  assert.match(result.text, /I think wages and rent/);
  assert.match(result.text, /does not judge/);
});

test('configured handler receives verified facts and explanation without changing them', async () => {
  let received;
  const result = await generateReflectionFeedback({
    env: {
      AI_REFLECTION_HANDLER: async (input) => {
        received = input;
        return { text: 'Targeted feedback from the configured handler.', provider: 'test-provider' };
      }
    },
    facts,
    explanation
  });
  assert.deepEqual(received, { facts, explanation });
  assert.equal(result.provider, 'test-provider');
  assert.equal(result.providerStatus, 'configured');
});

test('HTTP provider adapter sends grounded input and keeps credentials server-side', async () => {
  let request;
  const result = await generateReflectionFeedback({
    env: {
      AI_REFLECTION_BASE_URL: 'https://ai.example.test/reflections',
      AI_REFLECTION_API_KEY: 'secret-test-key',
      AI_REFLECTION_MODEL: 'test-model',
      AI_REFLECTION_PROVIDER_NAME: 'http-test-provider',
      AI_REFLECTION_FETCH: async (url, options) => {
        request = { url, options };
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'Grounded HTTP feedback.' } }] }) };
      }
    },
    facts,
    explanation
  });
  assert.equal(request.url, 'https://ai.example.test/reflections');
  assert.equal(request.options.headers.authorization, 'Bearer secret-test-key');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'test-model');
  assert.deepEqual(body.input.verifiedFacts, facts);
  assert.equal(body.input.memberExplanation, explanation);
  assert.equal(result.provider, 'http-test-provider');
  assert.equal(result.text, 'Grounded HTTP feedback.');
  assert.ok(!JSON.stringify(result).includes('secret-test-key'));
});

test('provider failure returns a labeled rules fallback rather than claiming AI', async () => {
  const result = await generateReflectionFeedback({
    env: {
      AI_REFLECTION_BASE_URL: 'https://ai.example.test/reflections',
      AI_REFLECTION_API_KEY: 'secret-test-key',
      AI_REFLECTION_FETCH: async () => { throw new Error('provider unavailable'); }
    },
    facts,
    explanation
  });
  assert.equal(result.provider, 'verified-record-rules');
  assert.equal(result.providerStatus, 'provider_unavailable_rules_fallback');
});
