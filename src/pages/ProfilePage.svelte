<section class="portal-page" id="profile-page" data-portal-page="profile" hidden aria-labelledby="membership-title">
  <div class="section-title page-heading">
    <div class="page-heading-copy">
      <p class="page-kicker">Profile · local learning record</p>
      <h1 id="membership-title">Profile</h1>
      <p class="page-subtitle">Review this fictional profile, its learning progress, and a read-only summary of locally tracked wealth.</p>
    </div>
  </div>
  <section class="panel member-card">
    <h2>Learning profile</h2>
    <div class="card-intro" id="member-profile-intro">This fictional profile belongs to the local learning simulation, not a club account.</div>
    <div class="field profile-switcher" id="profile-switcher">
      <label for="profile-switch-select">Switch local profile</label>
      <select class="control" id="profile-switch-select" aria-describedby="profile-switch-help">
        <option value="test-student">Student view</option>
        <option value="sample-jordan">Sample Jordan (practice)</option>
        <option value="sample-riley">Sample Riley (practice)</option>
        <option value="sample-casey">Sample Casey (practice)</option>
      </select>
      <span class="muted small" id="profile-switch-help">Each profile keeps its own learning setup and simulation data in this browser.</span>
    </div>
    <div class="member-grid">
      <div class="member-fact"><span>Name</span><strong id="profile-name">Student</strong></div>
      <div class="member-fact"><span>View</span><strong id="profile-role">Member · simulation only</strong></div>
      <div class="member-fact"><span>Internal simulation key</span><div class="id-row"><strong id="profile-id">test-student</strong><button class="copy-btn" id="copy-id" type="button">Copy simulation key</button></div><p class="form-message" id="copy-id-status" role="status" aria-live="polite" aria-atomic="true"></p></div>
      <div class="member-fact"><span>Storage</span><strong id="account-access-value">Browser-local only · no account or sign-in</strong></div>
      <div class="member-fact" id="life-background-fact" hidden>
        <span>Life background · fictional</span>
        <strong id="life-background-value"></strong>
      </div>
    </div>
    <p class="economy-policy-note">Each local profile starts with an invented, fictional life story — age, origin, family, and starting resources. It is not based on any real person and says nothing about real club members.</p>
  </section>
  <section class="panel" id="personal-progress-panel" aria-labelledby="personal-progress-title">
    <div class="economy-heading">
      <div>
        <p class="economy-kicker">MY PROGRESS · FICTIONAL</p>
        <h2 id="personal-progress-title">My learning progress</h2>
        <p class="card-intro">Only this profile’s own saved simulation data. Other profiles’ data stays out of student views, and nothing here is ranked or shared.</p>
      </div>
    </div>
    <dl class="economy-metrics" id="personal-progress-metrics" aria-label="This profile’s fictional learning progress"></dl>
    <p class="economy-policy-note">Progress is fictional and local to this browser; it is not a club record or real financial advice.</p>
  </section>

  <section class="panel economy-card" aria-labelledby="profile-wealth-title">
    <div class="economy-heading">
      <div>
        <p class="economy-kicker">MEMBER WEALTH · FICTIONAL</p>
        <h2 id="profile-wealth-title">Fictional wealth summary</h2>
        <p class="card-intro">A read-only estimate from this browser-local profile, using fictional Orbs and current in-app values only.</p>
      </div>
      <span class="pill economy-policy-label" id="profile-wealth-tier">Fictional local tier</span>
    </div>
    <dl class="economy-metrics" aria-label="Fictional member wealth breakdown">
      <div class="economy-metric economy-net-metric" id="profile-net-worth-metric" data-sign="positive">
        <dt>Fictional net worth</dt><dd id="profile-net-worth">—</dd>
      </div>
      <div class="economy-metric"><dt>Fictional assets</dt><dd id="profile-assets">—</dd></div>
      <div class="economy-metric"><dt>Fictional liabilities</dt><dd id="profile-liabilities">—</dd></div>
      <div class="economy-metric"><dt>Wallet</dt><dd id="profile-wallet">—</dd></div>
      <div class="economy-metric"><dt>Savings</dt><dd id="profile-savings">—</dd></div>
      <div class="economy-metric"><dt>Investments</dt><dd id="profile-investments">—</dd></div>
      <div class="economy-metric"><dt>Property equity</dt><dd id="profile-property-equity">—</dd></div>
      <div class="economy-metric"><dt>Business cash</dt><dd id="profile-business-cash">—</dd></div>
    </dl>
    <p class="economy-policy-note" id="profile-wealth-policy">Fictional in-app tiers based only on local net worth in Orbs; not a real-world financial or social assessment.</p>
  </section>
</section>
