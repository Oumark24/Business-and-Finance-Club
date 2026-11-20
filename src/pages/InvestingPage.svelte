<section class="portal-page" id="investing-page" data-portal-page="investing" hidden aria-label="Investing">
      <section id="investing-view" hidden aria-labelledby="investing-title">
        <div class="section-title"><h2 id="investing-title">Classroom investing</h2><span class="muted small">Fictional assets · synthetic quote fixtures</span></div>
        <div class="grid cards-two">
          <article class="panel market-card" aria-labelledby="market-title">
            <h3 id="market-title">Fictional classroom market</h3>
            <div class="card-intro">Every company and price below is a made-up classroom fixture. These are not live quotes or real securities.</div>
            <div class="market-table-wrap">
              <table class="market-table">
                <thead><tr><th scope="col">Asset</th><th scope="col">Fixture price</th><th scope="col">Scenario</th></tr></thead>
                <tbody id="market-table"><tr><td colspan="3" class="empty">Loading synthetic classroom fixtures…</td></tr></tbody>
              </table>
            </div>
          </article>

          <form class="panel form-card" id="trade-form">
            <h3>Record a simulated trade</h3>
            <div class="card-intro" id="trade-intro">Whole shares only. The database chooses the fixture price, applies your club's fee, and checks your wallet or shares.</div>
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
            <div class="trade-estimate" id="trade-estimate" role="status" aria-live="polite">Choose an available synthetic quote fixture.</div>
            <div class="card-intro" id="market-fee-note">Club fee: 50 basis points per trade. Final price and fee are checked by the database.</div>
            <button class="btn btn-primary full" type="submit" id="trade-button" disabled>Review and record trade</button>
            <div class="form-message" id="trade-message" role="status" aria-live="polite"></div>
          </form>
        </div>

        <div class="grid cards-two investment-secondary">
          <section class="panel portfolio-card" aria-labelledby="positions-title">
            <h3 id="positions-title">Your classroom positions</h3>
            <div class="card-intro" id="positions-intro">Only your own positions are visible to this account.</div>
            <div id="positions-list" class="activity-list"><div class="empty">Loading positions…</div></div>
          </section>
          <section class="panel portfolio-card" aria-labelledby="trades-title">
            <h3 id="trades-title">Your recent simulated trades</h3>
            <div class="card-intro" id="trades-intro">Trade history records the synthetic fixture price and the club-configured fee.</div>
            <div id="trade-history" class="activity-list"><div class="empty">Loading simulated trades…</div></div>
          </section>
        </div>
        <div class="status-box market-disclaimer" id="market-disclaimer">Classroom simulation only: no real companies, live market data, brokerage, bank connection, cash, or real-money trade is involved. Quotes are fixed synthetic fixtures until changed by a trusted database operator.</div>
      </section>
      </section>
