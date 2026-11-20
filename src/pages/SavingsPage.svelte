<section class="portal-page" id="savings-page" data-portal-page="savings" hidden aria-label="Savings">
      <section id="savings-goals-view" hidden aria-labelledby="savings-goals-title">
        <div class="section-title"><h2 id="savings-goals-title">Savings goals</h2><span class="muted small" id="goal-section-note">Personal targets · Private to you</span></div>
        <div class="grid cards-two">
          <form class="panel form-card" id="savings-goal-form">
            <h3>Set a savings target</h3>
            <div class="card-intro">Track what you are saving for. Goal actions change only goal details; they never move or edit orbs.</div>
            <div class="field">
              <label for="savings-goal-name">Goal name</label>
              <input class="control" id="savings-goal-name" name="goalName" maxlength="80" autocomplete="off" placeholder="For example, club trip" required>
            </div>
            <div class="field">
              <label for="savings-goal-target">Target (orbs)</label>
              <input class="control" id="savings-goal-target" name="target" type="number" min="0.01" max="90071992547409.91" step="0.01" inputmode="decimal" placeholder="0.00" required>
            </div>
            <div class="form-row">
              <button class="btn btn-primary full" type="submit" id="savings-goal-submit">Create goal</button>
              <button class="btn btn-secondary" type="button" id="savings-goal-cancel" hidden>Cancel edit</button>
            </div>
            <div class="form-message" id="savings-goal-message" role="status" aria-live="polite"></div>
          </form>
          <section class="panel portfolio-card" aria-labelledby="savings-goal-list-title">
            <h3 id="savings-goal-list-title">Your goals</h3>
            <div class="card-intro" id="goal-list-intro">Progress uses your ledger-derived savings balance, not a goal-editable amount. Each member can see and manage only their own goals.</div>
            <div id="savings-goal-list" class="activity-list"><div class="empty">Sign in to view your savings goals.</div></div>
          </section>
        </div>
      </section>
      </section>
