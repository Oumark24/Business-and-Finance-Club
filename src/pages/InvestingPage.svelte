<section class="portal-page" id="investing-page" data-portal-page="investing" hidden aria-label="Local investing practice">
  <section id="investing-view" aria-labelledby="investing-title">
    <div class="section-title"><h2 id="investing-title">Classroom investing</h2><span class="muted small">Invented companies · browser-local prices</span></div>
    <p class="card-intro" id="market-month">Fictional market month: November 2026. Prices move only when a game month successfully posts.</p>
    <div class="grid cards-two">
      <article class="panel market-card" aria-labelledby="market-title">
        <h3 id="market-title">Fictional classroom market</h3>
        <div class="card-intro">Every company and price below is invented for this local testing app. These are not live quotes or real securities.</div>
        <div class="market-table-wrap">
          <table class="market-table">
            <thead><tr><th scope="col">Asset</th><th scope="col">Fictional price &amp; move</th><th scope="col">Scenario</th></tr></thead>
            <tbody id="market-table"><tr><td colspan="3" class="empty">Loading fictional fixtures…</td></tr></tbody>
          </table>
        </div>
      </article>

      <form class="panel form-card" id="trade-form">
        <h3>Record a fictional trade</h3>
        <div class="card-intro" id="trade-intro">Whole shares only. Trades use the current fictional practice price and update sample balances and positions only in this browser.</div>
        <div class="field">
          <label for="trade-symbol">Fictional asset</label>
          <select class="control" id="trade-symbol" name="symbol" required></select>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="trade-side">Action</label>
            <select class="control" id="trade-side" name="side">
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
            </select>
          </div>
          <div class="field">
            <label for="trade-shares">Whole shares</label>
            <input class="control" id="trade-shares" name="shares" type="number" min="1" max="1000000" step="1" inputmode="numeric" value="1" required>
          </div>
        </div>
        <div class="trade-estimate" id="trade-estimate" role="status" aria-live="polite">Choose a fictional practice asset.</div>
        <div class="card-intro" id="market-fee-note">Practice fee: 0.50% per trade. The amount is calculated locally.</div>
        <button class="btn btn-primary full" type="submit" id="trade-button">Save fictional trade</button>
        <div class="form-message" id="trade-message" role="status" aria-live="polite"></div>
      </form>
    </div>

    <div class="grid cards-two investment-secondary">
      <section class="panel portfolio-card" aria-labelledby="positions-title">
        <h3 id="positions-title">Local positions</h3>
        <div class="card-intro" id="positions-intro">Current values use the latest fictional quote. Cost basis includes practice buy fees; realized gain/loss includes practice sell fees.</div>
        <div class="status-box portfolio-summary" id="portfolio-summary" aria-label="Fictional portfolio totals">Portfolio totals will update from this browser’s local positions.</div>
        <div id="positions-list" class="activity-list"><div class="empty">No sample classroom shares are recorded yet.</div></div>
      </section>
      <section class="panel portfolio-card" aria-labelledby="trades-title">
        <h3 id="trades-title">Recent local trades</h3>
        <div class="card-intro" id="trades-intro">Local trade records show fictional prices, practice fees, and realized gain/loss when shares are sold.</div>
        <div id="trade-history" class="activity-list"><div class="empty">No local trades are recorded yet.</div></div>
      </section>
    </div>
    <div class="status-box market-disclaimer" id="market-disclaimer">Local investing practice only: every asset and price move is fictional. Prices change only after a game month successfully posts; trades change sample data in this browser. There is no live market, brokerage, bank connection, cash, or real-money transaction.</div>
  </section>
</section>
