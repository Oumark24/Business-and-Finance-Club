<section class="portal-page" id="business-page" data-portal-page="business" hidden aria-label="Business simulation and local ideas">
  <div class="page-heading">
    <div class="page-heading-copy">
      <p class="page-kicker">Business · fictional practice</p>
      <h1>Business</h1>
      <p class="page-subtitle">Plan one local business and read its practice profit-and-loss statement. Supporting marketplace and idea tools stay tucked away until you need them.</p>
    </div>
    <span class="pill">Browser-local</span>
  </div>
  <section class="panel mh-ledger-card" aria-labelledby="mh-ledger-title">
    <div class="mh-ledger-heading">
      <h2 id="mh-ledger-title">Ledger</h2>
      <p id="mh-ledger-subtitle">Personal balances and recent activity for this fictional profile.</p>
    </div>
    <div class="mh-segment" id="mh-ledger-tabs" role="tablist" aria-label="Choose a ledger">
      <button class="mh-segment__item" id="mh-ledger-tab-personal" type="button" role="tab" aria-selected="true" aria-controls="mh-ledger-panel-personal" tabindex="0" data-ledger-scope="personal">Personal</button>
      <button class="mh-segment__item" id="mh-ledger-tab-business" type="button" role="tab" aria-selected="false" aria-controls="mh-ledger-panel-business" tabindex="-1" data-ledger-scope="business">Business</button>
    </div>
    <section class="mh-ledger-panel" id="mh-ledger-panel-personal" role="tabpanel" aria-labelledby="mh-ledger-tab-personal" tabindex="0">
      <dl class="mh-kpi-grid" aria-label="Personal balances">
        <div class="mh-kpi"><dt class="mh-kpi__label">Wallet balance</dt><dd class="mh-kpi__value tnum" id="mh-personal-wallet">—</dd><p class="mh-kpi__delta">Fictional Orbs · this browser</p></div>
        <div class="mh-kpi"><dt class="mh-kpi__label">Savings balance</dt><dd class="mh-kpi__value tnum" id="mh-personal-savings">—</dd><p class="mh-kpi__delta">Fictional Orbs · this browser</p></div>
      </dl>
      <h3 class="mh-receipt-heading">Recent personal activity</h3>
      <div class="mh-receipt-list" id="mh-personal-receipts"></div>
    </section>
    <section class="mh-ledger-panel" id="mh-ledger-panel-business" role="tabpanel" aria-labelledby="mh-ledger-tab-business" tabindex="0" hidden>
      <dl class="mh-kpi-grid" aria-label="Business balances and results">
        <div class="mh-kpi"><dt class="mh-kpi__label">Business cash</dt><dd class="mh-kpi__value tnum" id="mh-business-cash">—</dd><p class="mh-kpi__delta">Separate from your personal wallet</p></div>
        <div class="mh-kpi"><dt class="mh-kpi__label">Latest operating result</dt><dd class="mh-kpi__value tnum" id="mh-business-result">—</dd><p class="mh-kpi__delta" id="mh-business-result-month">No month posted</p></div>
      </dl>
      <h3 class="mh-receipt-heading">Monthly business receipts</h3>
      <div class="mh-receipt-list" id="mh-business-receipts"></div>
    </section>
  </section>
  <section class="panel business-simulator" id="business-simulator" aria-labelledby="business-simulator-title">
    <div class="business-simulator-heading">
      <div>
        <p class="business-kicker">LOCAL BUSINESS · FICTIONAL PRACTICE</p>
        <h2 id="business-simulator-title">My business</h2>
        <p class="card-intro">Plan a small neighborhood business and estimate a monthly profit-and-loss statement. New plans stay as unlaunched drafts; only an already-approved business settles with the next game month. All figures are fictional Orbs, not current NYC prices.</p>
      </div>
      <span class="pill">One local business</span>
    </div>

    <div class="business-simulator-layout">
      <form class="business-setup-form" id="business-setup-form">
        <div class="field">
          <label for="business-name">Business name</label>
          <input class="control" id="business-name" name="name" minlength="2" maxlength="80" autocomplete="off" value="Bronx Coffee Cart" required>
        </div>

        <div class="business-form-grid" id="business-startup-fields">
          <div class="field">
            <label for="business-startup-cost">One-time setup cost (Orbs)</label>
            <input class="control" id="business-startup-cost" name="startupCost" type="number" min="0" step="0.01" inputmode="decimal" value="600.00" required>
          </div>
          <div class="field">
            <label for="business-permit-fee">One-time permit fee (Orbs)</label>
            <input class="control" id="business-permit-fee" name="permitFee" type="number" min="0" step="0.01" inputmode="decimal" value="150.00" required>
          </div>
        </div>
        <div class="business-launch-summary" id="business-launch-summary">
          <span>Estimated launch cost · setup + permit · nothing charged while your plan is a draft</span>
          <strong id="business-launch-cost">◈750.00</strong>
        </div>
        <div class="business-active-summary" id="business-active-summary" hidden>
          <div><span class="business-label">One-time launch cost</span><strong id="business-startup-record">◈750.00</strong></div>
          <div><span class="business-label">Current business cash</span><strong id="business-cash-balance">◈0.00</strong></div>
          <div><span class="business-label">Last month posted</span><strong id="business-last-month">No month posted</strong></div>
          <div><span class="business-label">Business started</span><strong id="business-created-month">November 2026</strong></div>
        </div>

        <div class="business-form-grid">
          <div class="field">
            <label for="business-monthly-rent">Monthly space rent (Orbs)</label>
            <input class="control" id="business-monthly-rent" name="monthlyRent" type="number" min="0" step="0.01" inputmode="decimal" value="300.00" required>
          </div>
          <div class="field">
            <label for="business-supply-cost">Supplies per sale (Orbs)</label>
            <input class="control" id="business-supply-cost" name="supplyCost" type="number" min="0" step="0.01" inputmode="decimal" value="1.20" required>
          </div>
          <div class="field">
            <label for="business-selling-price">Price per sale (Orbs)</label>
            <input class="control" id="business-selling-price" name="sellingPrice" type="number" min="0" step="0.01" inputmode="decimal" value="4.00" required>
          </div>
          <div class="field">
            <label for="business-monthly-sales">Expected sales per month</label>
            <input class="control" id="business-monthly-sales" name="expectedSales" type="number" min="0" max="1000000" step="1" inputmode="numeric" value="330" required>
            <span class="business-field-note">Example assumption: about 15 sales a day for 22 days.</span>
          </div>
          <div class="field">
            <label for="business-staff-count">Staff members</label>
            <input class="control" id="business-staff-count" name="staffCount" type="number" min="0" max="10" step="1" inputmode="numeric" value="1" required>
          </div>
          <div class="field">
            <label for="business-staff-pay">Monthly pay per staff member (Orbs)</label>
            <input class="control" id="business-staff-pay" name="monthlyPayPerStaff" type="number" min="0" step="0.01" inputmode="decimal" value="250.00" required>
          </div>
        </div>

        <p class="business-form-note">Your plan is saved as an unlaunched draft: no business opens and no setup or permit Orbs are charged until the owner-approved launch-review workflow exists. The monthly P&amp;L includes sales, supplies, rent, and staff pay; it is pre-tax and does not add business taxes or loans.</p>
        <p class="muted small" id="business-local-note">This draft saves and runs in this browser only; nothing is sent to the club.</p>
        <button class="btn btn-primary full" type="submit" id="business-submit">Save draft plan</button>
        <p class="form-message" id="business-message" role="status" aria-live="polite"></p>
      </form>

      <aside class="business-forecast" aria-labelledby="business-pnl-heading">
        <div class="business-pnl-heading">
          <div>
            <span class="business-label">Estimated monthly P&amp;L</span>
            <h3 id="business-pnl-heading">Before tax</h3>
          </div>
          <span class="pill" id="business-pnl-month">Monthly estimate</span>
        </div>
        <dl class="business-pnl-grid">
          <div class="business-pnl-row" data-sign="positive"><dt>Sales revenue</dt><dd id="business-revenue">◈1,320.00</dd></div>
          <div class="business-pnl-row" data-sign="negative"><dt>Supplies</dt><dd id="business-supplies">−◈396.00</dd></div>
          <div class="business-pnl-row" data-sign="negative"><dt>Space rent</dt><dd id="business-rent">−◈300.00</dd></div>
          <div class="business-pnl-row" data-sign="negative"><dt>Staff pay</dt><dd id="business-staff-cost">−◈250.00</dd></div>
          <div class="business-pnl-row business-net-row" id="business-net-row" data-sign="positive"><dt>Estimated operating profit</dt><dd id="business-net-profit">+◈374.00</dd></div>
        </dl>
        <p class="business-pnl-note" id="business-pnl-note">Example assumptions only. Retained profit stays in business cash, separate from your wallet.</p>
        <p class="business-pnl-warning" id="business-pnl-warning" role="status" aria-live="polite"></p>
        <div class="business-month-link-wrap" id="business-month-link-wrap" hidden>
          <p>Business revenue and costs post together with the next global game month.</p>
          <button class="btn btn-secondary full" id="business-month-link" type="button" data-portal-target="overview">Open month controls</button>
        </div>
      </aside>
    </div>

    <section class="business-history-section" id="business-history-section" aria-labelledby="business-history-title" hidden>
      <div class="business-history-heading">
        <div><span class="business-label">Local ledger</span><h3 id="business-history-title">Monthly business results</h3></div>
        <span class="muted small">Up to the latest 24 months</span>
      </div>
      <div class="business-history-list" id="business-history-list"><div class="empty">No month settled yet.</div></div>
    </section>
  </section>

  <details class="tool-disclosure">
    <summary>
      <span class="tool-disclosure-mark" aria-hidden="true">M</span>
      <span class="tool-disclosure-copy">
        <strong id="marketplace-title">Local student marketplace</strong>
        <small>Buy fictional listings with this profile’s practice Orbs.</small>
      </span>
      <span class="tool-disclosure-meta">Browser-local</span>
      <span class="tool-disclosure-chevron" aria-hidden="true"></span>
    </summary>
  <section class="panel business-simulator" id="marketplace-section" aria-labelledby="marketplace-title">
    <p class="card-intro" id="marketplace-intro">Buy from clearly fictional local classmate profiles using this profile’s fictional wallet. Ordinary purchases need no approval. Buyers and sellers exist only in this browser.</p>
    <form id="marketplace-buy-form" class="business-setup-form">
      <div class="field">
        <label for="marketplace-listing">Listing</label>
        <select class="control" id="marketplace-listing"></select>
      </div>
      <div class="field">
        <label for="marketplace-quantity">Quantity</label>
        <select class="control" id="marketplace-quantity"></select>
      </div>
      <p class="muted small" id="marketplace-quote">Choose a listing to see the fictional price.</p>
      <button class="btn btn-primary full" type="submit" id="marketplace-buy-button">Buy with fictional Orbs</button>
      <div class="form-message mh-status-message" id="marketplace-message" role="status" aria-live="polite" aria-atomic="true"></div>
    </form>
    <h3 class="economy-policy-label" id="marketplace-receipts-title">Recent purchase receipts</h3>
    <div class="business-history-list" id="marketplace-purchases"><div class="empty">No purchases yet.</div></div>
    <h3 class="economy-policy-label" id="marketplace-ledger-title">Practice market ledger (this browser)</h3>
    <div class="business-history-list" id="marketplace-ledger"><div class="empty">No practice-market sales in this browser yet.</div></div>
  </section>
  </details>

  <details class="tool-disclosure">
    <summary>
      <span class="tool-disclosure-mark" aria-hidden="true">D</span>
      <span class="tool-disclosure-copy">
        <strong id="marketplace-drafts-title">My draft listings</strong>
        <small>Plan a fictional listing without making it tradable.</small>
      </span>
      <span class="tool-disclosure-meta">Drafts only</span>
      <span class="tool-disclosure-chevron" aria-hidden="true"></span>
    </summary>
  <section class="panel business-simulator" id="marketplace-drafts-section" aria-labelledby="marketplace-drafts-title">
    <p class="card-intro" id="marketplace-drafts-intro">Draft a fictional product or service for the future market. Drafts stay private to this browser and cannot become tradable listings until the owner-decided launch-review workflow exists.</p>
    <form id="marketplace-draft-form" class="business-setup-form">
      <div class="field">
        <label for="marketplace-draft-name">Listing name</label>
        <input class="control" id="marketplace-draft-name" maxlength="60" autocomplete="off" required>
      </div>
      <div class="field">
        <label for="marketplace-draft-kind">Kind</label>
        <select class="control" id="marketplace-draft-kind">
          <option value="product">Product</option>
          <option value="service">Service</option>
        </select>
      </div>
      <div class="field">
        <label for="marketplace-draft-price">Price (fictional Orbs)</label>
        <input class="control" id="marketplace-draft-price" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
      </div>
      <div class="field" id="marketplace-draft-stock-field">
        <label for="marketplace-draft-stock">Stock (products only)</label>
        <input class="control" id="marketplace-draft-stock" type="number" min="0" max="999" step="1" inputmode="numeric" value="1">
      </div>
      <button class="btn btn-secondary full" type="submit" id="marketplace-draft-button">Save draft listing</button>
      <p class="form-message" id="marketplace-draft-message" role="status" aria-live="polite"></p>
    </form>
    <div class="business-history-list" id="marketplace-draft-list"><div class="empty">No draft listings yet.</div></div>
  </section>
  </details>

  <details class="tool-disclosure">
    <summary>
      <span class="tool-disclosure-mark" aria-hidden="true">I</span>
      <span class="tool-disclosure-copy">
        <strong id="proposals-title">Business ideas</strong>
        <small>Try the local idea form; nothing is submitted for review.</small>
      </span>
      <span class="tool-disclosure-meta">Local only</span>
      <span class="tool-disclosure-chevron" aria-hidden="true"></span>
    </summary>
  <section id="proposals-view" aria-labelledby="proposals-title" class="proposals-body">
    <div class="grid cards-two">
      <form class="panel form-card" id="proposal-form">
        <h3>Try a student-run business idea</h3>
        <div class="card-intro" id="proposal-intro">Enter a fictional idea to try the form. It is stored only in this browser; no club leader receives or reviews it.</div>
        <div class="field">
          <label for="proposal-business-name">Business name</label>
          <input class="control" id="proposal-business-name" name="businessName" minlength="2" maxlength="80" autocomplete="off" required>
        </div>
        <div class="field">
          <label for="proposal-category">Business type</label>
          <select class="control" id="proposal-category" name="category" required>
            <option value="product">Product</option>
            <option value="service">Service</option>
            <option value="digital">Digital</option>
            <option value="community">Community</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div class="field">
          <label for="proposal-problem">Who would it help, and what need would it address?</label>
          <textarea class="control" id="proposal-problem" name="problemStatement" minlength="20" maxlength="1000" required></textarea>
        </div>
        <div class="field">
          <label for="proposal-offering">What product or service would you offer?</label>
          <textarea class="control" id="proposal-offering" name="offering" minlength="20" maxlength="1200" required></textarea>
        </div>
        <div class="field">
          <label for="proposal-plan">What would your first steps be?</label>
          <textarea class="control" id="proposal-plan" name="operatingPlan" minlength="20" maxlength="1500" required></textarea>
        </div>
        <button class="btn btn-primary full" type="submit" id="proposal-button">Save idea</button>
        <div class="form-message" id="proposal-message" role="status" aria-live="polite"></div>
      </form>
      <section class="panel portfolio-card" aria-labelledby="proposal-list-title">
        <h3 id="proposal-list-title">Your local ideas</h3>
        <div class="card-intro" id="proposal-list-intro">These are browser-local entries, not submissions to the club.</div>
        <div id="proposal-list" class="activity-list"><div class="empty">No local ideas yet. Add one to get started.</div></div>
      </section>
    </div>
    <div class="status-box market-disclaimer" id="proposal-disclaimer">Local idea entry: ideas are saved in this browser and are not sent for review, approval, funding, or launch.</div>
  </section>
  </details>
</section>
