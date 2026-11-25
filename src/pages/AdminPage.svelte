<section class="portal-page" id="admin-page" data-portal-page="admin" hidden aria-labelledby="admin-tools-title">
  <section id="admin-tools-view" hidden aria-labelledby="admin-tools-title">
    <div class="admin-header">
      <div>
        <h1 id="admin-tools-title">Local admin workspace</h1>
        <p>Use this local admin workspace to explore the existing layout with a fictional roster. The testing profile is not a real admin account; no changes affect club members or permissions.</p>
      </div>
      <button class="btn btn-secondary" id="admin-refresh-button" type="button">Refresh local roster</button>
    </div>
    <div class="status-box demo-admin-warning" role="note"><strong>Local testing only.</strong> Using the Local Admin testing profile is not sign-in or authorization. Roster edits are stored only in this browser and do not change access anywhere else.</div>
    <div class="admin-tabs" id="admin-tabs" role="tablist" aria-label="Local administration sections">
      <button class="admin-tab" id="admin-tab-overview" type="button" role="tab" aria-selected="true" aria-controls="admin-panel-overview" data-admin-target="overview">Overview</button>
      <button class="admin-tab" id="admin-tab-members" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-members" data-admin-target="members" tabindex="-1">Rosters &amp; roles</button>
      <button class="admin-tab" id="admin-tab-modules" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-modules" data-admin-target="modules" tabindex="-1">Club modules</button>
      <button class="admin-tab" id="admin-tab-settings" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-settings" data-admin-target="settings" tabindex="-1">Safeguards</button>
    </div>

    <div class="admin-panel" id="admin-panel-overview" role="tabpanel" aria-labelledby="admin-tab-overview" data-admin-panel="overview">
      <div class="grid admin-metrics" aria-label="Fictional sample member totals">
        <article class="panel admin-metric"><span class="admin-metric-label">Sample members</span><strong class="admin-metric-value" id="admin-count-members">—</strong><span class="admin-metric-note">Fictional roster in this browser</span></article>
        <article class="panel admin-metric"><span class="admin-metric-label">Local admin profiles</span><strong class="admin-metric-value" id="admin-count-admins">—</strong><span class="admin-metric-note">Role label only · not permission</span></article>
        <article class="panel admin-metric"><span class="admin-metric-label">Local officer profiles</span><strong class="admin-metric-value" id="admin-count-officers">—</strong><span class="admin-metric-note">Sample role labels</span></article>
        <article class="panel admin-metric"><span class="admin-metric-label">Local treasurer profiles</span><strong class="admin-metric-value" id="admin-count-treasurers">—</strong><span class="admin-metric-note">Sample role labels</span></article>
      </div>
      <div class="section-title"><h2>Product screens in this local build</h2></div>
      <div class="grid admin-module-grid">
        <article class="panel admin-module-card"><h3>Wallet &amp; savings</h3><span class="admin-module-copy">Fictional Orbs balances, local transfers, and savings goals update only in this browser.</span><span class="admin-module-status limited">Local testing</span></article>
        <article class="panel admin-module-card"><h3>Classroom investing</h3><span class="admin-module-copy">Made-up companies and fixed fixture prices let you try the sample trade screens.</span><span class="admin-module-status limited">No live market</span></article>
        <article class="panel admin-module-card"><h3>Business ideas</h3><span class="admin-module-copy">Ideas are stored in this browser only; there is no club submission or review service.</span><span class="admin-module-status limited">Local notes only</span></article>
        <article class="panel admin-module-card"><h3>Look Studio</h3><span class="admin-module-copy">Appearance settings and saved looks remain in browser storage and are preserved when local test data is reset.</span><span class="admin-module-status limited">Browser-local</span></article>
      </div>
      <div class="admin-callout">Do not enter real personal or financial information. This local build has no accounts, shared database, audit system, or remote safeguards.</div>
    </div>

    <div class="admin-panel" id="admin-panel-members" role="tabpanel" aria-labelledby="admin-tab-members" data-admin-panel="members" hidden>
      <section class="panel member-card" aria-labelledby="admin-members-title">
        <h2 id="admin-members-title">Fictional sample roster</h2>
        <div class="card-intro">Try changing a sample role to see the local interaction. The edit is not an approval and does not grant or remove real access.</div>
        <div class="admin-filter-row">
          <div class="field"><label for="admin-member-search">Search sample name or ID</label><input class="control" id="admin-member-search" type="search" autocomplete="off" placeholder="Search sample roster"></div>
          <div class="field"><label for="admin-role-filter">Filter sample role</label><select class="control" id="admin-role-filter"><option value="all">All roles</option><option value="member">Member</option><option value="officer">Officer</option><option value="treasurer">Treasurer</option><option value="admin">Admin</option></select></div>
        </div>
        <div class="admin-roster-meta" id="admin-roster-meta" aria-live="polite">Loading fictional roster…</div>
        <div class="activity-list" id="admin-member-list" aria-live="polite"><div class="empty">Loading sample members…</div></div>
      </section>
      <section class="panel member-card public-roster-card" id="public-roster-draft" aria-labelledby="public-roster-title">
        <div class="section-title">
          <h2 id="public-roster-title">Public roster draft</h2>
          <span class="admin-module-status limited">Browser-local · not shared</span>
        </div>
        <p class="card-intro">A separate draft for public club aliases and roles. It starts empty and is not connected to the fictional sample roster or a live club roster.</p>
        <div class="status-box demo-admin-warning" id="public-roster-local-only-notice" role="note"><strong>Local only; not shared.</strong> Add public aliases and one club role only. Do not enter legal names, emails, phone numbers, student IDs, account details, financial balances, or other private information. There is no shared database or server authorization. Resetting fictional demo data does not clear this separate draft.</div>
        <form id="public-roster-form">
          <div class="admin-filter-row">
            <div class="field"><label for="public-roster-alias">Public alias</label><input class="control" id="public-roster-alias" type="text" maxlength="40" autocomplete="off" required></div>
            <div class="field"><label for="public-roster-role">Club role</label><select class="control" id="public-roster-role"><option value="member">Member</option><option value="officer">Officer</option><option value="treasurer">Treasurer</option></select></div>
          </div>
          <div class="admin-member-controls"><button class="btn btn-primary" type="submit">Add alias to draft</button></div>
        </form>
        <div class="admin-roster-meta" id="public-roster-meta" aria-live="polite">0 entries · saved only in this browser · not shared</div>
        <div class="activity-list" id="public-roster-list" aria-live="polite"><div class="empty">No entries in this browser-local draft yet.</div></div>
        <div class="form-message" id="public-roster-message" role="status" aria-live="polite"></div>
      </section>
    </div>

    <div class="admin-panel" id="admin-panel-modules" role="tabpanel" aria-labelledby="admin-tab-modules" data-admin-panel="modules" hidden>
      <div class="grid admin-module-grid">
        <article class="panel admin-module-card"><h3>Local wallet &amp; savings</h3><span class="admin-module-copy">Transactions alter only the fictional sample data saved in this browser.</span><span class="admin-module-status limited">No real accounts</span></article>
        <article class="panel admin-module-card"><h3>Local member transfers</h3><span class="admin-module-copy">Transfers move Orbs between two fictional sample personas stored on this device.</span><span class="admin-module-status limited">No one is contacted</span></article>
        <article class="panel admin-module-card"><h3>Investing practice</h3><span class="admin-module-copy">Fictional companies, fixed sample prices, and local-only positions; no brokerage or investment advice.</span><span class="admin-module-status limited">No live market</span></article>
        <article class="panel admin-module-card"><h3>Savings goals</h3><span class="admin-module-copy">Goal names, targets, and progress remain in this local testing app.</span><span class="admin-module-status limited">Local only</span></article>
        <article class="panel admin-module-card"><h3>Business ideas</h3><span class="admin-module-copy">The form saves notes in the browser; there is no submission, review, or approval workflow.</span><span class="admin-module-status limited">Not submitted</span></article>
        <article class="panel admin-module-card"><h3>Other club systems</h3><span class="admin-module-copy">Jobs, rent, payroll, taxes, rewards, proposals, real-estate, and shared membership services are not connected in this local-first frontend build.</span><span class="admin-module-status off">Not available here</span></article>
      </div>
    </div>

    <div class="admin-panel" id="admin-panel-settings" role="tabpanel" aria-labelledby="admin-tab-settings" data-admin-panel="settings" hidden>
      <div class="grid admin-settings-grid">
        <article class="panel admin-setting-card"><h3>No account or sign-in</h3><span class="admin-module-copy">There are no user accounts, passwords, sessions, or real permissions in this browser-local testing mode.</span></article>
        <article class="panel admin-setting-card"><h3>Storage is not secure</h3><span class="admin-module-copy">Local test data is stored in this browser and can be changed or cleared by anyone using this device.</span></article>
        <article class="panel admin-setting-card"><h3>No shared data or audit trail</h3><span class="admin-module-copy">Transfers, role labels, and ideas are not transmitted, audited, or visible to other people.</span></article>
        <article class="panel admin-setting-card"><h3>Fictional Orbs only</h3><span class="admin-module-copy">There is no cash, payment, live market, brokerage, tax, rent, or bank functionality.</span></article>
        <article class="panel admin-setting-card"><h3>Reset is available</h3><span class="admin-module-copy">Use Reset app demo data in the header to restore the fictional sample app data. Saved scenario plans for each profile and Look Studio settings are kept.</span></article>
        <article class="panel admin-setting-card"><h3>No remote controls</h3><span class="admin-module-copy">This page does not configure or control any real club service or account.</span></article>
      </div>
    </div>
    <div class="form-message" id="admin-role-message" role="status" aria-live="polite"></div>
  </section>
</section>
