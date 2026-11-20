<section class="portal-page" id="overview-page" data-portal-page="overview" aria-label="Overview">
      <div class="dashboard-head">
        <div>
          <h1>Welcome, <span id="member-name">member</span></h1>
          <p class="dashboard-context"><strong id="club-label">Business &amp; Finance Club</strong><span class="dashboard-context-separator" aria-hidden="true">·</span><span id="portal-summary">Your balances and activity come from the club ledger.</span></p>
        </div>
        <span class="pill" id="role-pill">Member</span>
      </div>
      <div class="grid balance-grid" aria-label="Account balances">
        <article class="panel balance-card">
          <div class="balance-label" id="wallet-label">Wallet · Available</div>
          <div class="balance-amount" id="wallet-balance">—</div>
          <div class="balance-caption" id="wallet-caption">Simulated orbs for sending and spending</div>
        </article>
        <article class="panel balance-card savings">
          <div class="balance-label" id="savings-label">Savings</div>
          <div class="balance-amount" id="savings-balance">—</div>
          <div class="balance-caption" id="savings-caption">A separate club-ledger account</div>
        </article>
      </div>

      <div class="section-title"><h2>Wallet actions</h2><span class="muted small" id="wallet-actions-help">All writes are validated by the database</span></div>
      <div class="grid cards-two">
        <form class="panel form-card" id="transfer-form">
          <h3 id="transfer-title">Send orbs to a member</h3>
          <div class="card-intro" id="transfer-intro">Transfers are immediate. Confirm the member ID and amount; you cannot send more than your wallet balance.</div>
          <div class="field">
            <label for="recipient-id">Recipient member ID</label>
            <input class="control" id="recipient-id" name="recipient" inputmode="text" autocomplete="off" aria-describedby="recipient-help" placeholder="UUID from the recipient" required>
            <span class="muted small" id="recipient-help">Ask the member to copy their ID from Profile, under Member ID, and send it to you. Share IDs only within your club.</span>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="transfer-amount">Amount (orbs)</label>
              <input class="control" id="transfer-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
            </div>
            <div class="field">
              <label for="transfer-note">Note</label>
              <input class="control" id="transfer-note" name="note" maxlength="240" placeholder="Optional">
            </div>
          </div>
          <button class="btn btn-primary full" type="submit" id="transfer-button">Send orbs now</button>
          <div class="form-message" id="transfer-message" role="status" aria-live="polite"></div>
        </form>

        <form class="panel form-card" id="move-form">
          <h3 id="move-title">Move between accounts</h3>
          <div class="card-intro" id="move-intro">A move changes where your orbs are held, not your total balance.</div>
          <div class="field">
            <label for="move-direction">Direction</label>
            <select class="control" id="move-direction" name="direction">
              <option value="wallet_to_savings">Wallet → Savings</option>
              <option value="savings_to_wallet">Savings → Wallet</option>
            </select>
          </div>
          <div class="field">
            <label for="move-amount">Amount (orbs)</label>
            <input class="control" id="move-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
          </div>
          <button class="btn btn-secondary full" type="submit" id="move-button">Move orbs</button>
          <div class="form-message" id="move-message" role="status" aria-live="polite"></div>
        </form>
      </div>
      </section>
