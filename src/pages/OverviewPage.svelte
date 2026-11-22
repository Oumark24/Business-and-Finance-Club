<section class="portal-page" id="overview-page" data-portal-page="overview" aria-label="Overview">
  <div class="dashboard-head">
    <div>
      <h1>Welcome, <span id="member-name">Test Student</span></h1>
      <p class="dashboard-context"><strong id="club-label">Business &amp; Finance Club · local testing</strong><span class="dashboard-context-separator" aria-hidden="true">·</span><span id="portal-summary">Fictional data for this browser only.</span></p>
    </div>
    <span class="pill" id="role-pill">Member · local</span>
  </div>
  <div class="grid balance-grid" aria-label="Fictional local balances">
    <article class="panel balance-card">
      <div class="balance-label" id="wallet-label">Local wallet · fictional balance</div>
      <div class="balance-amount" id="wallet-balance">◈1,500.00</div>
      <div class="balance-caption" id="wallet-caption">Fictional Orbs saved only in this browser</div>
    </article>
    <article class="panel balance-card savings">
      <div class="balance-label" id="savings-label">Local savings · fictional balance</div>
      <div class="balance-amount" id="savings-balance">◈0.00</div>
      <div class="balance-caption" id="savings-caption">A local testing balance; not a real account</div>
    </article>
  </div>

  <section class="panel economy-card" aria-labelledby="economy-title">
    <div class="economy-heading">
      <div>
        <p class="economy-kicker">CITY ECONOMY · PRACTICE RULES</p>
        <h2 id="economy-title">Monthly cash flow</h2>
        <p class="card-intro">Choose a borough, then advance the game clock to post a fictional paycheck and monthly bills.</p>
      </div>
      <span class="pill economy-policy-label">In-app policy</span>
    </div>

    <div class="economy-setup">
      <div class="field economy-borough-field">
        <label for="economy-borough">Home borough · room-share rent</label>
        <select class="control" id="economy-borough" name="borough">
          <option value="bronx">Bronx</option>
          <option value="brooklyn">Brooklyn</option>
          <option value="manhattan">Manhattan</option>
          <option value="queens">Queens</option>
          <option value="staten-island">Staten Island</option>
        </select>
      </div>
      <div class="economy-job">
        <span class="economy-label">Starter job</span>
        <strong id="economy-job-name">Café assistant</strong>
        <span class="economy-job-detail" id="economy-job-detail">80 hours/month × ◈20.00 per hour</span>
      </div>
    </div>

    <div class="economy-clock">
      <div class="economy-clock-stat">
        <span class="economy-label">Current game month</span>
        <strong id="economy-current-month">November 2026</strong>
      </div>
      <div class="economy-clock-stat">
        <span class="economy-label">Next month to simulate</span>
        <strong id="economy-next-month">December 2026</strong>
      </div>
      <button class="btn btn-primary economy-advance-button" id="economy-advance-button" type="button">Advance one month</button>
    </div>

    <div class="economy-forecast-heading">
      <h3 id="economy-forecast-title">Next-month estimate</h3>
      <span class="muted small" id="economy-forecast-borough">Bronx room-share policy</span>
    </div>
    <dl class="economy-metrics" aria-labelledby="economy-forecast-title">
      <div class="economy-metric" data-sign="positive">
        <dt>Gross paycheck</dt><dd id="economy-gross-pay">+◈1,600.00</dd>
      </div>
      <div class="economy-metric" data-sign="negative">
        <dt>Tax withheld · 10%</dt><dd id="economy-tax-withheld">−◈160.00</dd>
      </div>
      <div class="economy-metric" data-sign="positive">
        <dt>Take-home pay</dt><dd id="economy-take-home">+◈1,440.00</dd>
      </div>
      <div class="economy-metric" data-sign="negative">
        <dt>Room-share rent</dt><dd id="economy-rent">−◈600.00</dd>
      </div>
      <div class="economy-metric" data-sign="negative">
        <dt>Transit</dt><dd id="economy-transit">−◈100.00</dd>
      </div>
      <div class="economy-metric" data-sign="negative">
        <dt>Food</dt><dd id="economy-food">−◈250.00</dd>
      </div>
      <div class="economy-metric" data-sign="negative">
        <dt>Utilities</dt><dd id="economy-utilities">−◈75.00</dd>
      </div>
      <div class="economy-metric economy-net-metric" id="economy-net-metric" data-sign="positive">
        <dt>Net monthly cash flow</dt><dd id="economy-net-flow">+◈415.00</dd>
      </div>
    </dl>

    <p class="status-box economy-last-posted" id="economy-last-posted">No month posted yet. Your current wallet and savings stay unchanged until you advance the game clock.</p>
    <p class="economy-policy-note">These are fictional Orbs and fixed in-app policy figures—not current NYC prices, real taxes, or financial advice. Advancing updates only this browser; it never sends a real payment.</p>
    <div class="form-message" id="economy-message" role="status" aria-live="polite"></div>
  </section>

  <div class="section-title"><h2>Wallet actions</h2><span class="muted small" id="wallet-actions-help">Local actions change only browser-stored sample data.</span></div>
  <div class="grid cards-two">
    <form class="panel form-card" id="transfer-form">
      <h3 id="transfer-title">Record a local transfer</h3>
      <div class="card-intro" id="transfer-intro">Choose a fictional sample member and amount. The change stays in this browser and is not sent to anyone.</div>
      <div class="field">
        <label for="recipient-id">Sample recipient</label>
        <select class="control" id="recipient-id" name="recipient" aria-describedby="recipient-help" required>
          <option value="">Choose a sample member</option>
          <option value="sample-jordan">Sample Jordan · sample-jordan</option>
          <option value="sample-riley">Sample Riley · sample-riley</option>
        </select>
        <span class="muted small" id="recipient-help">These are local test records, not real member accounts.</span>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="transfer-amount">Amount (fictional Orbs)</label>
          <input class="control" id="transfer-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
        </div>
        <div class="field">
          <label for="transfer-note">Note</label>
          <input class="control" id="transfer-note" name="note" maxlength="240" placeholder="Optional">
        </div>
      </div>
      <button class="btn btn-primary full" type="submit" id="transfer-button">Save local transfer</button>
      <div class="form-message" id="transfer-message" role="status" aria-live="polite"></div>
    </form>

    <form class="panel form-card" id="move-form">
      <h3 id="move-title">Move between wallet and savings</h3>
      <div class="card-intro" id="move-intro">Move fictional Orbs between this local wallet and savings balance. The change stays in this browser.</div>
      <div class="field">
        <label for="move-direction">Direction</label>
        <select class="control" id="move-direction" name="direction">
          <option value="wallet_to_savings">Wallet → Savings</option>
          <option value="savings_to_wallet">Savings → Wallet</option>
        </select>
      </div>
      <div class="field">
        <label for="move-amount">Amount (fictional Orbs)</label>
        <input class="control" id="move-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
      </div>
      <button class="btn btn-secondary full" type="submit" id="move-button">Save local move</button>
      <div class="form-message" id="move-message" role="status" aria-live="polite"></div>
    </form>
  </div>
</section>
