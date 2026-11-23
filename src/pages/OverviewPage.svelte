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
        <p class="card-intro">Set up a fictional borough, job, and home type, then advance the game clock to post a paycheck and monthly bills.</p>
      </div>
      <span class="pill economy-policy-label">In-app policy</span>
    </div>

    <section class="economy-setup-panel" id="economy-setup-panel" aria-labelledby="economy-setup-title">
      <div class="economy-setup-copy">
        <h3 id="economy-setup-title">Set up your starting life</h3>
        <p>Choose a borough, fictional job, and home type. Until you save, the forecast and advance action use your current saved choices. Saving updates the forecast only; it never changes balances, game month, or posted history.</p>
      </div>
      <form class="economy-choice-form" id="economy-setup-form">
        <div class="economy-choice-grid">
          <div class="field">
            <label for="economy-setup-borough">Borough</label>
            <select class="control" id="economy-setup-borough" name="borough">
              <option value="bronx">Bronx</option>
              <option value="brooklyn">Brooklyn</option>
              <option value="manhattan">Manhattan</option>
              <option value="queens">Queens</option>
              <option value="staten-island">Staten Island</option>
            </select>
          </div>
          <div class="field">
            <label for="economy-setup-job">In-app job</label>
            <select class="control" id="economy-setup-job" name="job">
              <option value="cafe-assistant">Café assistant</option>
              <option value="grocery-clerk">Grocery clerk</option>
              <option value="library-aide">Library aide</option>
              <option value="bike-courier">Bike courier</option>
            </select>
          </div>
          <div class="field">
            <label for="economy-setup-apartment">Home type</label>
            <select class="control" id="economy-setup-apartment" name="apartment">
              <option value="shared-room">Shared room</option>
              <option value="private-room">Private room</option>
              <option value="studio-apartment">Studio apartment</option>
            </select>
          </div>
        </div>
        <p class="economy-setup-disclaimer">Wages and housing costs are fictional game rules—not actual NYC market prices, taxes, or financial advice.</p>
        <div class="economy-setup-actions">
          <button class="btn btn-primary" type="submit" id="economy-setup-save">Save choices</button>
          <button class="btn btn-secondary" type="button" id="economy-setup-dismiss">Skip for now</button>
        </div>
      </form>
    </section>

    <div class="economy-setup-summary" id="economy-setup-summary" hidden>
      <div>
        <span class="economy-label">Current fictional home setup</span>
        <strong id="economy-profile-summary">Bronx · Café assistant · Shared room</strong>
      </div>
      <button class="btn btn-secondary" id="economy-setup-edit" type="button">Edit choices</button>
    </div>

    <section class="property-panel career-panel" aria-labelledby="career-title">
      <div class="property-heading">
        <div>
          <p class="economy-kicker">TRAINING · FICTIONAL CAREER PATH</p>
          <h3 id="career-title">Build your career</h3>
          <p class="card-intro">Complete optional training as you post monthly paychecks, then choose a newly unlocked role for future payrolls.</p>
        </div>
        <span class="pill">Free in-app training</span>
      </div>
      <p class="property-location" id="career-current-role">Current job: Café assistant</p>
      <p class="muted small" id="career-progress-summary">Training progress appears here after you start a course.</p>
      <div class="property-comparison" id="career-course-list" aria-label="Fictional training courses"></div>
      <p class="economy-policy-note">Training has no Orb fee and never changes a paycheck already posted. Progress counts only when the whole month successfully settles; a course unlocks its job after the final month posts.</p>
      <div class="form-message" id="career-message" role="status" aria-live="polite"></div>
    </section>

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
      <span class="muted small" id="economy-forecast-borough">Bronx · Shared room · fictional policy</span>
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
        <dt id="economy-housing-label">Monthly housing rent</dt><dd id="economy-rent">−◈600.00</dd>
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
      <div class="economy-metric economy-interest-metric" data-sign="positive">
        <dt>Monthly savings interest estimate · fictional 2% APR</dt><dd id="economy-savings-interest-estimate">+◈0.00</dd>
      </div>
    </dl>

    <section class="property-panel" aria-labelledby="property-title">
      <div class="property-heading">
        <div>
          <p class="economy-kicker">RENT OR BUY · FICTIONAL NYC SCENARIO</p>
          <h3 id="property-title">Choose a housing path</h3>
          <p class="property-location" id="property-location">Bronx · Shared room · fixed in-app example</p>
        </div>
        <span class="pill" id="property-status">Renter</span>
      </div>
      <div class="property-comparison">
        <section class="property-case" aria-labelledby="property-rent-title">
          <h4 id="property-rent-title">Keep renting</h4>
          <dl class="property-facts">
            <div><dt>Monthly rent</dt><dd id="property-monthly-rent">◈600.00</dd></div>
            <div><dt>Rent over 5 years · flat</dt><dd id="property-rent-five-year">◈36,000.00</dd></div>
          </dl>
        </section>
        <section class="property-case property-buy-case" aria-labelledby="property-buy-title">
          <h4 id="property-buy-title">Buy in the simulation</h4>
          <dl class="property-facts">
            <div><dt>Fictional purchase price</dt><dd id="property-purchase-price">◈60,000.00</dd></div>
            <div><dt>Wallet down payment · 10%</dt><dd id="property-down-payment">◈6,000.00</dd></div>
            <div><dt>Monthly mortgage, tax &amp; upkeep</dt><dd id="property-monthly-owner-cost">◈378.76</dd></div>
            <div><dt>Owner housing cost over 5 years</dt><dd id="property-owner-five-year-cost">◈22,725.60</dd></div>
            <div><dt>Mortgage interest over 5 years</dt><dd id="property-interest-five-year">◈15,674.74</dd></div>
            <div><dt>Principal paid over 5 years</dt><dd id="property-principal-five-year">◈3,750.86</dd></div>
            <div><dt>Estimated equity after 5 years</dt><dd id="property-equity-five-year">◈9,750.86</dd></div>
            <div class="property-current-equity-row"><dt>Current loan / equity</dt><dd><span id="property-current-loan">◈54,000.00</span> / <span id="property-current-equity">◈6,000.00</span></dd></div>
          </dl>
          <div class="property-actions">
            <button class="btn btn-primary" id="property-buy-button" type="button">Buy in simulation · ◈6,000.00 down</button>
            <button class="btn btn-secondary" id="property-sell-button" type="button" hidden>Sell in simulation</button>
          </div>
        </section>
      </div>
      <p class="property-cash-note" id="property-cash-note">A purchase uses the local wallet only; savings and business cash remain separate.</p>
      <p class="property-policy-note" id="property-policy-note">The five-year owner-cost total includes mortgage principal and interest, property tax, and upkeep; it excludes the one-time down payment shown separately. Projected equity is shown separately too. Price is fixed at 100 months of this in-app rent. Mortgage: fictional 6% APR over 30 years; tax: 0.60% and upkeep: 0.50% annually. The five-year projection covers up to 60 future game months; rent and home value stay flat, with no fees, appreciation, or real-world pricing. This is educational only, not a mortgage offer or financial advice.</p>
      <div class="form-message" id="property-message" role="status" aria-live="polite"></div>
    </section>

    <p class="status-box economy-last-posted" id="economy-last-posted">No month posted yet. Your current wallet and savings stay unchanged until you advance the game clock.</p>
    <p class="economy-policy-note">These are fictional Orbs and fixed in-app policy figures—not current NYC prices, real taxes, or financial advice. Savings interest is estimated as the current savings balance × 2% APR ÷ 12, rounded to the nearest cent (half up), and credited once when a game month advances. Advancing updates only this browser; it never sends a real payment.</p>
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
