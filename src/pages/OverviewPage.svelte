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
