<section class="portal-page" id="admin-page" data-portal-page="admin" hidden aria-labelledby="admin-tools-title">
      <section id="admin-tools-view" hidden aria-labelledby="admin-tools-title">
        <div class="admin-header">
          <div>
            <h1 id="admin-tools-title">Club control center</h1>
            <p>Review member access and the tools MH Orbs actually supports. Financial activity stays simulated and member-scoped.</p>
          </div>
          <button class="btn btn-secondary" id="admin-refresh-button" type="button">Refresh roster</button>
        </div>
        <div class="admin-tabs" id="admin-tabs" role="tablist" aria-label="Club administration sections">
          <button class="admin-tab" id="admin-tab-overview" type="button" role="tab" aria-selected="true" aria-controls="admin-panel-overview" data-admin-target="overview">Overview</button>
          <button class="admin-tab" id="admin-tab-members" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-members" data-admin-target="members" tabindex="-1">Members &amp; roles</button>
          <button class="admin-tab" id="admin-tab-modules" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-modules" data-admin-target="modules" tabindex="-1">Club modules</button>
          <button class="admin-tab" id="admin-tab-settings" type="button" role="tab" aria-selected="false" aria-controls="admin-panel-settings" data-admin-target="settings" tabindex="-1">Settings &amp; safeguards</button>
        </div>

        <div class="admin-panel" id="admin-panel-overview" role="tabpanel" aria-labelledby="admin-tab-overview" data-admin-panel="overview">
          <div class="grid admin-metrics" aria-label="Club member totals">
            <article class="panel admin-metric"><span class="admin-metric-label">Club members</span><strong class="admin-metric-value" id="admin-count-members">—</strong><span class="admin-metric-note">Returned by the admin-only member roster</span></article>
            <article class="panel admin-metric"><span class="admin-metric-label">Admins</span><strong class="admin-metric-value" id="admin-count-admins">—</strong><span class="admin-metric-note">At least one admin is always protected</span></article>
            <article class="panel admin-metric"><span class="admin-metric-label">Officers</span><strong class="admin-metric-value" id="admin-count-officers">—</strong><span class="admin-metric-note">Role access only; no financial write power</span></article>
            <article class="panel admin-metric"><span class="admin-metric-label">Treasurers</span><strong class="admin-metric-value" id="admin-count-treasurers">—</strong><span class="admin-metric-note">Role label only; no admin ledger access</span></article>
          </div>
          <div class="section-title"><h2>Current club operations</h2></div>
          <div class="grid admin-module-grid">
            <article class="panel admin-module-card"><h3>Member access · roster and role governance</h3><span class="admin-module-copy">Review club members and change another member’s role through the guarded server RPC.</span><span class="admin-module-status">Available to admins</span></article>
            <article class="panel admin-module-card"><h3>Simulated economy · wallet, savings and ledger</h3><span class="admin-module-copy">Members use validated transfers, account moves, and simulated trades. Admins cannot inspect or edit another member’s balances.</span><span class="admin-module-status limited">Member-scoped</span></article>
            <article class="panel admin-module-card"><h3>Student businesses · proposal intake</h3><span class="admin-module-copy">Members can submit non-financial ideas. Cross-member review and approval are not enabled in this admin console.</span><span class="admin-module-status limited">Intake only</span></article>
            <article class="panel admin-module-card"><h3>Classroom investing · fictional market</h3><span class="admin-module-copy">The member view uses fixed synthetic fixtures and a database-validated trade flow; no live prices or brokerage.</span><span class="admin-module-status limited">Simulation only</span></article>
          </div>
          <div class="admin-callout">No real money is held or moved. Admins do not get a balance-adjustment button, and the ledger remains append-only.</div>
        </div>

        <div class="admin-panel" id="admin-panel-members" role="tabpanel" aria-labelledby="admin-tab-members" data-admin-panel="members" hidden>
          <section class="panel member-card" aria-labelledby="admin-members-title">
            <h2 id="admin-members-title">Member access</h2>
            <div class="card-intro">Search the admin-provided roster and manage roles for other club members. Changes are audited; you cannot change your own role or remove the club’s last admin.</div>
            <div class="admin-filter-row">
              <div class="field"><label for="admin-member-search">Search name or member ID</label><input class="control" id="admin-member-search" type="search" autocomplete="off" placeholder="Search the roster"></div>
              <div class="field"><label for="admin-role-filter">Filter by role</label><select class="control" id="admin-role-filter"><option value="all">All roles</option><option value="member">Member</option><option value="officer">Officer</option><option value="treasurer">Treasurer</option><option value="admin">Admin</option></select></div>
            </div>
            <div class="admin-roster-meta" id="admin-roster-meta" aria-live="polite">Loading roster…</div>
            <div class="activity-list" id="admin-member-list" aria-live="polite"><div class="empty">Loading club members…</div></div>
          </section>
        </div>

        <div class="admin-panel" id="admin-panel-modules" role="tabpanel" aria-labelledby="admin-tab-modules" data-admin-panel="modules" hidden>
          <div class="grid admin-module-grid">
            <article class="panel admin-module-card"><h3>Wallet &amp; savings for members</h3><span class="admin-module-copy">Owner-scoped accounts with balances derived from the ledger. No admin payout or manual adjustment control.</span><span class="admin-module-status limited">No admin balance access</span></article>
            <article class="panel admin-module-card"><h3>Member transfers &amp; account moves</h3><span class="admin-module-copy">Member-initiated actions use atomic, idempotent RPCs; direct client writes to ledger records are denied.</span><span class="admin-module-status limited">Member action only</span></article>
            <article class="panel admin-module-card"><h3>Investing practice for members</h3><span class="admin-module-copy">Fictional companies, fixed synthetic quote fixtures, member-owned positions, and database-validated simulated trades.</span><span class="admin-module-status limited">No live market</span></article>
            <article class="panel admin-module-card"><h3>Savings goals for members</h3><span class="admin-module-copy">Members manage only their own goal names and targets. Goal actions do not write to balances or the ledger.</span><span class="admin-module-status limited">Private to owner</span></article>
            <article class="panel admin-module-card"><h3>Business proposals for members</h3><span class="admin-module-copy">Validated non-financial submissions remain visible only to their submitting member; admin review and status changes are not implemented.</span><span class="admin-module-status limited">No review controls</span></article>
            <article class="panel admin-module-card"><h3>Jobs, rewards &amp; classroom marketplace</h3><span class="admin-module-copy">Earnings, job assignments, store purchases, real-estate/rent, tickets, missions, taxes, and interest controls are not available in this backend.</span><span class="admin-module-status off">No active controls</span></article>
          </div>
          <div class="admin-callout">This inventory reflects the current Supabase schema and role permissions. Unimplemented items are informational only—not switches or forms that imply an action occurred.</div>
        </div>

        <div class="admin-panel" id="admin-panel-settings" role="tabpanel" aria-labelledby="admin-tab-settings" data-admin-panel="settings" hidden>
          <div class="grid admin-settings-grid">
            <article class="panel admin-setting-card"><h3>Sign-up · verified email, member by default</h3><span class="admin-module-copy">New verified accounts join the fixed club as members. A requested account type does not grant privileges.</span></article>
            <article class="panel admin-setting-card"><h3>Role security · self-change blocked, last admin protected</h3><span class="admin-module-copy">Role changes use the admin RPC, reject self-changes, and keep at least one admin in the club.</span></article>
            <article class="panel admin-setting-card"><h3>Audit trail · role changes are recorded</h3><span class="admin-module-copy">Role updates append an audit record. This console does not expose private audit-table access or offer deletion.</span></article>
            <article class="panel admin-setting-card"><h3>Financial scope · fictional orbs only</h3><span class="admin-module-copy">No cash, payments, brokerage, live quotes, interest, taxes, or admin balance editing is enabled here.</span></article>
            <article class="panel admin-setting-card"><h3>Privacy · balances &amp; proposals stay scoped</h3><span class="admin-module-copy">This view receives names, member IDs, roles, and join dates only. Members retain owner-scoped access to balances and proposal details.</span></article>
            <article class="panel admin-setting-card"><h3>Configuration · no unsupported switches</h3><span class="admin-module-copy">Themes, dashboard visibility, linked classes, automation, payouts, rent schedules, and fee changes are not editable in this console.</span></article>
          </div>
        </div>
        <div class="form-message" id="admin-role-message" role="status" aria-live="polite"></div>
      </section>
      </section>
