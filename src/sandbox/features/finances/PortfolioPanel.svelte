<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../../api-client.js';

  let { identity } = $props();
  let portfolio = $state(null);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let symbol = $state('ORB');
  let side = $state('buy');
  let shares = $state(1);

  async function load() {
    loading = true;
    error = '';
    try {
      portfolio = await sandboxFetch('/api/sandbox/finances/portfolio', identity);
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  async function submitTrade(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    try {
      await sandboxFetch('/api/sandbox/finances/portfolio/trades', identity, {
        method: 'POST',
        body: { symbol, side, shares: Number(shares), idempotencyKey: crypto.randomUUID() }
      });
      notice = `${side === 'buy' ? 'Purchase' : 'Sale'} posted at the server quote.`;
      await load();
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }

  onMount(load);
</script>

<section class="panel" aria-labelledby="portfolio-heading">
  <h3 id="portfolio-heading">Personal practice portfolio</h3>
  <p>Practice assets use persistent server quotes and ledger-backed trades. Fees are 0.50% of the gross trade.</p>
  {#if loading}
    <p role="status">Loading portfolio…</p>
  {:else if error && !portfolio}
    <p class="auth-error" role="alert">{error}</p>
    <button type="button" onclick={load}>Try again</button>
  {:else if portfolio}
    <p>Practice market month: <strong>{portfolio.marketMonth}</strong></p>
    <ul aria-label="Persistent practice quotes">
      {#each portfolio.quotes as quote (quote.symbol)}
        <li>{quote.symbol} · {formatOrbs(quote.price)} · {quote.changeBps / 100}% monthly change</li>
      {/each}
    </ul>

    <form onsubmit={submitTrade}>
      <label>Asset
        <select bind:value={symbol}>
          {#each portfolio.quotes as quote (quote.symbol)}
            <option value={quote.symbol}>{quote.symbol}</option>
          {/each}
        </select>
      </label>
      <label>Order
        <select bind:value={side}>
          <option value="buy">Buy</option>
          <option value="sell">Sell</option>
        </select>
      </label>
      <label>Whole shares <input type="number" min="1" max="1000000" step="1" bind:value={shares} required /></label>
      <button type="submit" disabled={busy}>{busy ? 'Posting…' : 'Post trade'}</button>
    </form>
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if error}<p class="auth-error" role="alert">{error}</p>{/if}

    <h4>Open positions</h4>
    {#if portfolio.positions.length === 0}
      <p>No open practice positions.</p>
    {:else}
      <ul>
        {#each portfolio.positions as position (position.positionId)}
          <li>
            <strong>{position.symbol}</strong> · {position.shares} shares ·
            cost {formatOrbs(position.costBasis)} · value {formatOrbs(position.positionValue)} ·
            unrealized {formatOrbs(position.positionGainLoss)}
          </li>
        {/each}
      </ul>
    {/if}

    <dl class="snapshot-grid">
      <dt>Portfolio cost basis</dt><dd>{formatOrbs(portfolio.totals.costBasisCents)}</dd>
      <dt>Current practice value</dt><dd>{formatOrbs(portfolio.totals.currentValueCents)}</dd>
      <dt>Unrealized gain/loss</dt><dd>{formatOrbs(portfolio.totals.unrealizedGainLossCents)}</dd>
      <dt>Realized gain/loss</dt><dd>{formatOrbs(portfolio.totals.realizedGainLossCents)}</dd>
    </dl>

    {#if portfolio.trades.length > 0}
      <h4>Recent trades</h4>
      <ul>
        {#each portfolio.trades as trade (trade.tradeId)}
          <li>{trade.side} · {trade.shares} {trade.symbol} · gross {formatOrbs(trade.gross)} ·
            fee {formatOrbs(trade.fee)}{#if trade.side === 'sell'} · realized {formatOrbs(trade.realizedPl)}{/if}</li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>
