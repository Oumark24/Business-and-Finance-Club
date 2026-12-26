// Server-side reflection provider adapter. Verified financial facts and the
// member's explanation are the only inputs sent to a configured provider.
// Credentials remain in the Worker environment and are never returned to the
// browser or written to logs.

function rulesFallback(facts, explanation) {
  return {
    provider: 'verified-record-rules',
    providerStatus: 'fallback',
    text: `Facts: available cash ${facts.availableCash} Orbs; net worth ${facts.netWorth} Orbs; ${facts.recentActivityCount} recent recorded activities. Your interpretation: ${explanation} Next, identify one money-inflow, one outflow, and one trade-off to investigate. This feedback does not judge the outcome or change financial records.`
  };
}

function usableText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 4000
    ? value.trim()
    : null;
}

async function configuredHandler(env, facts, explanation) {
  if (typeof env?.AI_REFLECTION_HANDLER !== 'function') return null;
  try {
    const result = await env.AI_REFLECTION_HANDLER({ facts, explanation });
    const text = usableText(typeof result === 'string' ? result : result?.text);
    if (!text) return null;
    return {
      text,
      provider: typeof result?.provider === 'string' && result.provider.length > 0
        ? result.provider.slice(0, 80)
        : 'configured-ai',
      providerStatus: 'configured'
    };
  } catch {
    return null;
  }
}

async function httpProvider(env, facts, explanation) {
  const baseUrl = env?.AI_REFLECTION_BASE_URL;
  const apiKey = env?.AI_REFLECTION_API_KEY;
  if (!baseUrl || !apiKey) return null;
  const fetcher = env?.AI_REFLECTION_FETCH ?? globalThis.fetch;
  if (typeof fetcher !== 'function') return null;
  try {
    const response = await fetcher(baseUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: env.AI_REFLECTION_MODEL ?? undefined,
        input: {
          verifiedFacts: facts,
          memberExplanation: explanation,
          instructions: 'Analyze the verified records and the member explanation. Give targeted, balanced feedback; do not judge solely by outcome and do not request financial changes.'
        }
      })
    });
    if (!response?.ok) return null;
    const payload = await response.json();
    const text = usableText(
      payload?.text ?? payload?.output_text ?? payload?.choices?.[0]?.message?.content
    );
    if (!text) return null;
    return {
      text,
      provider: env.AI_REFLECTION_PROVIDER_NAME ?? 'configured-ai',
      providerStatus: 'configured'
    };
  } catch {
    return null;
  }
}

export async function generateReflectionFeedback({ env, facts, explanation }) {
  const configured = await configuredHandler(env, facts, explanation)
    ?? await httpProvider(env, facts, explanation);
  if (configured) return configured;
  return {
    ...rulesFallback(facts, explanation),
    providerStatus: env?.AI_REFLECTION_API_KEY || env?.AI_REFLECTION_HANDLER
      ? 'provider_unavailable_rules_fallback'
      : 'rules_fallback'
  };
}
