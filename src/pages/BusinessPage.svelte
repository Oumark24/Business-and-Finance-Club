<section class="portal-page" id="business-page" data-portal-page="business" hidden aria-label="Business proposals">
      <section id="proposals-view" hidden aria-labelledby="proposals-title">
        <div class="section-title"><h2 id="proposals-title">Business proposals</h2><span class="muted small">Non-financial · Status visible to you</span></div>
        <div class="grid cards-two">
          <form class="panel form-card" id="proposal-form">
            <h3>Propose a student-run business</h3>
            <div class="card-intro" id="proposal-intro">Share the customer need, your offering, and first steps. A submission asks for later club-leader review; it does not create a business or spend or move orbs.</div>
            <div class="field">
              <label for="proposal-business-name">Proposed business name</label>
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
            <button class="btn btn-primary full" type="submit" id="proposal-button">Submit for review</button>
            <div class="form-message" id="proposal-message" role="status" aria-live="polite"></div>
          </form>
          <section class="panel portfolio-card" aria-labelledby="proposal-list-title">
            <h3 id="proposal-list-title">Your submissions</h3>
            <div class="card-intro" id="proposal-list-intro">Only your own proposals are shown. Status starts at “Submitted”; review and status changes are not available in this student portal yet.</div>
            <div id="proposal-list" class="activity-list"><div class="empty">Loading your proposals…</div></div>
          </section>
        </div>
        <div class="status-box market-disclaimer" id="proposal-disclaimer">Proposal intake only: no budgets, payments, inventory, marketplace listings, or business launch are part of this step. A club leader must review proposals separately.</div>
      </section>
      </section>
