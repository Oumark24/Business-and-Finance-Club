<section class="portal-page" id="savings-page" data-portal-page="savings" hidden aria-label="Savings">
  <section id="savings-goals-view" aria-labelledby="savings-goals-title">
    <div class="section-title"><h2 id="savings-goals-title">Savings goals</h2><span class="muted small" id="goal-section-note">Local testing targets · not synced</span></div>
    <div class="grid cards-two">
      <form class="panel form-card" id="savings-goal-form">
        <h3>Set a savings target</h3>
        <div class="card-intro">Track a fictional goal in this browser. Goal actions change only goal details; they never move Orbs.</div>
        <div class="field">
          <label for="savings-goal-name">Goal name</label>
          <input class="control" id="savings-goal-name" name="goalName" maxlength="80" autocomplete="off" placeholder="For example, club trip" required>
        </div>
        <div class="field">
          <label for="savings-goal-target">Target (fictional Orbs)</label>
          <input class="control" id="savings-goal-target" name="target" type="number" min="0.01" max="90071992547409.91" step="0.01" inputmode="decimal" placeholder="0.00" required>
        </div>
        <div class="form-row">
          <button class="btn btn-primary full" type="submit" id="savings-goal-submit">Create savings goal</button>
          <button class="btn btn-secondary" type="button" id="savings-goal-cancel" hidden>Cancel edit</button>
        </div>
        <div class="form-message" id="savings-goal-message" role="status" aria-live="polite"></div>
      </form>
      <section class="panel portfolio-card" aria-labelledby="savings-goal-list-title">
        <h3 id="savings-goal-list-title">Your savings goals</h3>
        <div class="card-intro" id="goal-list-intro">Progress uses this persona’s fictional browser-local savings balance. It is not shared or backed up.</div>
        <div id="savings-goal-list" class="activity-list"><div class="empty">No savings targets yet. Add one to get started.</div></div>
      </section>
    </div>
  </section>
</section>
