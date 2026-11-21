<section class="portal-page" id="business-page" data-portal-page="business" hidden aria-label="Local business ideas">
  <section id="proposals-view" aria-labelledby="proposals-title">
    <div class="section-title"><h2 id="proposals-title">Business ideas</h2><span class="muted small">Local only · no review workflow</span></div>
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
        <button class="btn btn-primary full" type="submit" id="proposal-button">Save local idea</button>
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
</section>
