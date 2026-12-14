<section class="portal-page" id="admin-page" data-portal-page="admin" hidden aria-labelledby="admin-tools-title">
  <section id="admin-tools-view" hidden aria-labelledby="admin-tools-title">
    <div class="admin-header page-heading">
      <div class="page-heading-copy">
        <p class="page-kicker">Admin · local workspace</p>
        <h1 id="admin-tools-title">Club administration</h1>
        <p class="page-subtitle">Manage a privacy-preserving roster using public aliases and club roles. This browser-only version does not sync updates with the club.</p>
      </div>
    </div>
    <div class="status-box demo-admin-warning" id="public-roster-local-only-notice" role="note"><strong>Local workspace only.</strong> The roster starts empty. Add a public alias and club role only; do not enter legal names, emails, phone numbers, student IDs, account details, financial balances, or other private information. Changes saved here are not shared with the club; no shared database or server authorization is connected yet.</div>
    <div class="admin-tabs" id="admin-tabs" role="tablist" aria-label="Club administration sections">
      <button class="admin-tab" id="admin-tab-members" type="button" role="tab" aria-selected="true" aria-controls="admin-panel-members" data-admin-target="members">Club roster</button>
      <button class="admin-tab" id="admin-tab-modules" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-modules" data-admin-target="modules" tabindex="-1">Club modules</button>
      <button class="admin-tab" id="admin-tab-settings" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-settings" data-admin-target="settings" tabindex="-1">Safeguards</button>
    </div>

    <div class="admin-panel" id="admin-panel-members" role="tabpanel" aria-labelledby="admin-tab-members" data-admin-panel="members">
      <section class="panel member-card public-roster-card" id="club-roster" aria-labelledby="public-roster-title">
        <div class="section-title">
          <h2 id="public-roster-title">Club roster</h2>
          <span class="admin-module-status limited">Browser-local · not shared</span>
        </div>
        <p class="card-intro">This roster starts blank and contains only public aliases and club roles. Changes stay in this browser until shared storage is connected.</p>
        <form id="public-roster-form">
          <div class="admin-filter-row">
            <div class="field"><label for="public-roster-alias">Public alias</label><input class="control" id="public-roster-alias" type="text" maxlength="40" autocomplete="off" required></div>
            <div class="field"><label for="public-roster-role">Club role</label><select class="control" id="public-roster-role"><option value="member">Member</option><option value="officer">Officer</option><option value="treasurer">Treasurer</option></select></div>
          </div>
          <p class="muted small" id="public-roster-role-note">Member, Officer, and Treasurer are labels for the roster entry only; they do not grant or enforce permissions in this simulation.</p>
          <div class="admin-member-controls"><button class="btn btn-primary" type="submit">Add alias to roster</button></div>
        </form>
        <div class="admin-roster-meta" id="public-roster-meta" aria-live="polite">0 entries · saved only in this browser · not shared</div>
        <div class="activity-list" id="public-roster-list" aria-live="polite"><div class="empty">No members yet. The roster starts empty until shared club storage is connected; add a public alias to begin.</div></div>
        <div class="form-message" id="public-roster-message" role="status" aria-live="polite"></div>
      </section>
    </div>

    <div class="admin-panel" id="admin-panel-modules" role="tabpanel" aria-labelledby="admin-tab-modules" data-admin-panel="modules" hidden>
      <div class="grid admin-module-grid">
        <article class="panel admin-module-card"><h3>Simulation wallet &amp; savings</h3><span class="admin-module-copy">Transactions update fictional balances saved only in this browser.</span><span class="admin-module-status limited">No real accounts</span></article>
        <article class="panel admin-module-card"><h3>Practice transfers</h3><span class="admin-module-copy">Transfers move fictional Orbs between simulation profiles on this device.</span><span class="admin-module-status limited">No one is contacted</span></article>
        <article class="panel admin-module-card"><h3>Investing practice</h3><span class="admin-module-copy">Fictional companies, fixed sample prices, and local-only positions; no brokerage or investment advice.</span><span class="admin-module-status limited">No live market</span></article>
        <article class="panel admin-module-card"><h3>Savings goals</h3><span class="admin-module-copy">Goal names, targets, and progress stay in this browser’s learning simulation.</span><span class="admin-module-status limited">Browser only</span></article>
        <article class="panel admin-module-card"><h3>Business ideas</h3><span class="admin-module-copy">The form saves notes in the browser; there is no submission, review, or approval workflow.</span><span class="admin-module-status limited">Not submitted</span></article>
        <article class="panel admin-module-card"><h3>Real club systems</h3><span class="admin-module-copy">No real or connected club job board, payroll, housing, tax, or membership service exists in this build. The simulation’s own jobs, rent, payroll, taxes, and property features are fictional local learning models saved in this browser.</span><span class="admin-module-status off">Not connected</span></article>
      </div>
    </div>

    <div class="admin-panel" id="admin-panel-settings" role="tabpanel" aria-labelledby="admin-tab-settings" data-admin-panel="settings" hidden>
      <div class="grid admin-settings-grid">
        <article class="panel admin-setting-card"><h3>No account or sign-in</h3><span class="admin-module-copy">There are no user accounts, passwords, sessions, or real permissions in this local learning simulation.</span></article>
        <article class="panel admin-setting-card"><h3>Storage is not secure</h3><span class="admin-module-copy">Simulation data is stored in this browser and can be changed or cleared by anyone using this device.</span></article>
        <article class="panel admin-setting-card"><h3>No shared data or audit trail</h3><span class="admin-module-copy">Simulation transfers, profile views, and ideas are not transmitted, audited, or visible to other people.</span></article>
        <article class="panel admin-setting-card"><h3>Fictional Orbs only</h3><span class="admin-module-copy">Orbs are fictional tokens with no cash value. There is no real payment, live market, brokerage, or connected banking, tax, or rent service; the simulation’s tax, rent, and banking features are fictional practice models in this browser.</span></article>
        <article class="panel admin-setting-card"><h3>Reset is available</h3><span class="admin-module-copy">Student profiles reset from Overview: open Edit setup, then Profile and data options → Reset this browser’s data to reset simulation data. Saved scenario plans for each profile and Look Studio settings are kept.</span></article>
        <article class="panel admin-setting-card"><h3>No remote controls</h3><span class="admin-module-copy">This page does not configure or control any real club service or account.</span></article>
      </div>
      <section class="panel member-card" id="class-insights-panel" aria-labelledby="class-insights-title">
        <div class="section-title">
          <h2 id="class-insights-title">Simulation class insights</h2>
          <span class="admin-module-status limited">Admin-only · aggregates</span>
        </div>
        <p class="card-intro" id="class-insights-intro">Whole-cohort figures for the fictional local simulation, shown here only. They contain no names, identities, or rankings and cannot be seen from student views.</p>
        <dl class="economy-metrics" id="class-insights-metrics" aria-label="Fictional simulation class aggregates"></dl>
        <div class="admin-member-controls">
          <button class="btn btn-secondary" id="insight-copy" type="button">Copy shareable summary</button>
        </div>
        <p class="form-message" id="insight-copy-status" role="status" aria-live="polite"></p>
        <p class="economy-policy-note">Aggregates describe only this browser’s fictional simulation. Sharing beyond this browser is an admin action; student views never include these figures.</p>
      </section>
    </div>
  </section>
</section>
