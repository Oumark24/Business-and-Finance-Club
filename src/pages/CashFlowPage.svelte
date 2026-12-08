<script>
  import BottomSheet from '../components/BottomSheet.svelte';
</script>

<!-- Focused destination for the monthly cash-flow simulation: borough/job/home
     setup, career training, housing paths, and the month clock. All element
     ids and app.js contracts are unchanged from their Overview origins. -->
<section class="portal-page" id="cash-flow-page" data-portal-page="cash-flow" hidden aria-label="Cash flow">
  <div class="section-title page-heading">
    <div class="page-heading-copy">
      <p class="page-kicker">Cash flow · monthly simulation</p>
      <h1 id="cash-flow-title" tabindex="-1">Monthly cash flow</h1>
      <p class="page-subtitle">Set up a fictional borough, job, and home type, then advance the game clock to post a paycheck and monthly bills. Career training and housing paths live here too.</p>
    </div>
    <span class="pill economy-policy-label">In-app policy</span>
  </div>
  <section class="panel economy-card" aria-label="Monthly cash flow details">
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
            <dt>Tax withheld · <span class="tnum">10%</span></dt><dd id="economy-tax-withheld">−◈160.00</dd>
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
            <dt>Monthly savings interest estimate · fictional <span class="tnum">2%</span> APR</dt><dd id="economy-savings-interest-estimate">+◈0.00</dd>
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
            <div><dt>Rent over <span class="tnum">5</span> years · flat</dt><dd id="property-rent-five-year">◈36,000.00</dd></div>
          </dl>
        </section>
        <section class="property-case property-buy-case" aria-labelledby="property-buy-title">
          <h4 id="property-buy-title">Buy in the simulation</h4>
          <dl class="property-facts">
            <div><dt>Fictional purchase price</dt><dd id="property-purchase-price">◈60,000.00</dd></div>
              <div><dt>Wallet down payment · <span class="tnum">10%</span></dt><dd id="property-down-payment">◈6,000.00</dd></div>
            <div><dt>Monthly mortgage, tax &amp; upkeep</dt><dd id="property-monthly-owner-cost">◈378.76</dd></div>
              <div><dt>Owner housing cost over <span class="tnum">5</span> years</dt><dd id="property-owner-five-year-cost">◈22,725.60</dd></div>
              <div><dt>Mortgage interest over <span class="tnum">5</span> years</dt><dd id="property-interest-five-year">◈15,674.74</dd></div>
              <div><dt>Principal paid over <span class="tnum">5</span> years</dt><dd id="property-principal-five-year">◈3,750.86</dd></div>
              <div><dt>Estimated equity after <span class="tnum">5</span> years</dt><dd id="property-equity-five-year">◈9,750.86</dd></div>
              <div class="property-current-equity-row"><dt>Current loan / equity</dt><dd><span class="tnum" id="property-current-loan">◈54,000.00</span> / <span class="tnum" id="property-current-equity">◈6,000.00</span></dd></div>
          </dl>
          <div class="property-actions">
            <button class="btn btn-primary" id="property-buy-button" type="button"><span>Buy · </span><span class="tnum" id="property-buy-amount">◈6,000.00</span><span> down</span></button>
            <button class="btn btn-secondary" id="property-sell-button" type="button" hidden><span>Sell at flat value · </span><span class="tnum" id="property-sell-amount">◈6,000.00</span><span> to wallet</span></button>
          </div>
        </section>
      </div>
      <p class="property-cash-note tnum" id="property-cash-note">A purchase uses the local wallet only; savings and business cash remain separate.</p>
      <p class="property-policy-note">The five-year owner-cost total includes mortgage principal and interest, property tax, and upkeep; it excludes the one-time down payment shown separately. Projected equity is shown separately too. Price is fixed at <span class="tnum">100</span> months of this in-app rent. Mortgage: fictional <span class="tnum">6%</span> APR over <span class="tnum">30</span> years; tax: <span class="tnum">0.60%</span> and upkeep: <span class="tnum">0.50%</span> annually. The five-year projection covers up to <span class="tnum">60</span> future game months; rent and home value stay flat, with no fees, appreciation, or real-world pricing. This is educational only, not a mortgage offer or financial advice.</p>
      <div class="form-message" id="property-message" role="status" aria-live="polite"></div>
    </section>

    <p class="status-box economy-last-posted tnum" id="economy-last-posted">No month posted yet. Your current wallet and savings stay unchanged until you advance the game clock.</p>
    <p class="economy-policy-note">These are fictional Orbs and fixed in-app policy figures—not current NYC prices, real taxes, or financial advice. Savings interest is estimated as the current savings balance × 2% APR ÷ 12, rounded to the nearest cent (half up), and credited once when a game month advances. Advancing updates only this browser; it never sends a real payment.</p>
    <div class="economy-policy-note">Key term: <BottomSheet term="Cash flow" definition="Cash flow is the money coming in and going out over a period. In this fictional profile, positive cash flow means modeled income is higher than modeled bills." /></div>
    <div class="form-message" id="economy-message" role="status" aria-live="polite"></div>
  </section>
</section>
