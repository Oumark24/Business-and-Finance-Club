<script>
import { onMount, tick } from 'svelte';
import { BUDGET_STRESS_POLICY_NOTE, simulateMonthlyBudgetStress } from '../sim/budget-stress.js';
import { buildScenarioReflectionPrompt, getStudentOpportunity, loadStudentScenarioProgress, resolveStudentTwist, saveStudentScenarioProgress, SHARED_SCENARIO, SHARED_SCENARIOS } from '../sim/shared-scenarios.js';
import { getSavedScenarioIds } from '../sim/scenario-progress-summary.js';
import OnboardingWelcome from '../components/OnboardingWelcome.svelte';
import BottomSheet from '../components/BottomSheet.svelte';

  /* Collapse long Overview sections on load; shortcut links expand their target first. */
  onMount(() => {
    const page = document.getElementById('overview-page');
    if (!page || page.dataset.overviewCollapseReady === '1') return undefined;
    page.dataset.overviewCollapseReady = '1';
    const collapseGroup = (nodes, headingNode) => {
      if (!nodes || !nodes.length) return null;
      const anchor = nodes[0];
      const details = document.createElement('details');
      details.className = 'overview-collapse';
      const summary = document.createElement('summary');
      const chevron = document.createElement('span');
      chevron.className = 'overview-collapse-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      summary.append(chevron);
      anchor.before(details);
      if (headingNode) summary.append(headingNode);
      details.append(summary, ...nodes.filter((node) => node !== headingNode));
      return details;
    };
    const economy = page.querySelector('section.economy-card:not(.shared-scenario-card)');
    const stress = page.querySelector('section.budget-stress-card');
    const walletTitle = page.querySelector('#wallet-actions-title')?.closest('.section-title');
    if (economy) collapseGroup([economy], economy.querySelector('#economy-title'));
    if (stress) collapseGroup([stress], stress.querySelector('#budget-stress-title'));
    if (walletTitle) {
      const walletGrid = walletTitle.nextElementSibling;
      collapseGroup(walletGrid ? [walletTitle, walletGrid] : [walletTitle], walletTitle);
    }
    const expandForId = (id) => {
      if (!id) return;
      const target = document.getElementById(id);
      if (target) target.closest('details.overview-collapse')?.setAttribute('open', '');
    };
    const onClick = (event) => {
      const link = event.target?.closest?.('a[href^="#"]');
      if (link) expandForId(link.getAttribute('href').slice(1));
    };
    const onHashChange = () => expandForId(window.location.hash.slice(1));
    document.addEventListener('click', onClick, true);
    window.addEventListener('hashchange', onHashChange);
    expandForId(window.location.hash.slice(1));
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('hashchange', onHashChange);
    };
  });

let onboardingActive = true;
let currentBudget = null;
  let activeScenarioStudentId = '';
  let activeScenarioId = SHARED_SCENARIO.id;
  let scenarioProgress = null;
  let savedScenarioIds = [];
  let scenarioChoiceId = '';
  let scenarioOpportunityResponse = '';
  let scenarioMessage = '';
  let scenarioMessageIsError = false;
  let scenarioSaving = false;
  let incomeReductionPercent = 20;
  let billIncreasePercent = 20;
  const budgetStressPresets = [
    { name: 'Pay cut', label: 'Pay cut · 20%', incomeReductionPercent: 20, billIncreasePercent: 0 },
    { name: 'Higher bills', label: 'Higher bills · 20%', incomeReductionPercent: 0, billIncreasePercent: 20 },
    { name: 'Combined squeeze', label: 'Combined squeeze · 20% each', incomeReductionPercent: 20, billIncreasePercent: 20 }
  ];

  function applyBudgetStressPreset(preset) {
    incomeReductionPercent = preset.incomeReductionPercent;
    billIncreasePercent = preset.billIncreasePercent;
  }

  function parseOrbCents(value) {
    const match = /^([+−-]?)◈([+−-]?)([\d,]+)\.(\d{2})$/.exec(String(value ?? '').trim());
    if (!match) return null;
    const cents = Number(match[3].replace(/,/g, '')) * 100 + Number(match[4]);
    if (!Number.isSafeInteger(cents)) return null;
    return match[1] === '−' || match[1] === '-' || match[2] === '−' || match[2] === '-'
      ? -cents
      : cents;
  }

  function readCurrentBudget(root) {
    const netPayCents = parseOrbCents(root.querySelector('#economy-take-home')?.textContent);
    const netFlowCents = parseOrbCents(root.querySelector('#economy-net-flow')?.textContent);
    const totalBillsCents = parseOrbCents(root.querySelector('[data-cash-cushion-value="bills"]')?.textContent);
    const walletCents = parseOrbCents(root.querySelector('[data-cash-cushion-value="wallet"]')?.textContent);
    const unassignedSavingsCents = parseOrbCents(root.querySelector('[data-cash-cushion-value="savings"]')?.textContent);
    const values = [netPayCents, netFlowCents, totalBillsCents, walletCents, unassignedSavingsCents];
    if ([netPayCents, totalBillsCents, walletCents, unassignedSavingsCents]
      .some((value) => value === null || value < 0)
      || netFlowCents === null
      || totalBillsCents === 0
      || netPayCents - totalBillsCents !== netFlowCents) return null;

    const reserveCents = walletCents + unassignedSavingsCents;
    if (!Number.isSafeInteger(reserveCents)) return null;

    return {
      monthlyPolicy: { netPayCents, totalBillsCents },
      reserveCents,
      signature: values.join(':')
    };
  }

  function formatOrbCents(cents) {
    if (!Number.isSafeInteger(cents)) return '—';
    const absolute = Math.abs(cents);
    const sign = cents < 0 ? '−' : '';
    return `◈${sign}${Math.floor(absolute / 100).toLocaleString('en-US')}.${String(absolute % 100).padStart(2, '0')}`;
  }

  function formatSignedOrbCents(cents) {
    return `${cents < 0 ? '−' : '+'}${formatOrbCents(Math.abs(cents))}`;
  }

  function formatRunway(result) {
    if (result.status !== 'shortfall') return 'Reserve stays intact';
    const months = result.fullShortfallMonthsCovered;
    return `${months} full ${months === 1 ? 'month' : 'months'} + ${formatOrbCents(result.reserveAfterFullShortfallMonthsCents)} left`;
  }

  function describeScenario(result) {
    if (result.status === 'shortfall') {
      const months = result.fullShortfallMonthsCovered;
      return `This scenario leaves ${formatOrbCents(result.monthlyShortfallCents)} short each month. The available reserve covers ${months} full ${months === 1 ? 'month' : 'months'}, with ${formatOrbCents(result.reserveAfterFullShortfallMonthsCents)} left.`;
    }
    if (result.status === 'balanced') return 'Stressed take-home pay exactly matches monthly bills, so this scenario does not draw on the reserve.';
    return `Stressed income still exceeds bills by ${formatOrbCents(result.monthlyCashFlowCents)} per month; this scenario does not draw on the reserve.`;
  }

  function getScenarioStorage() {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  function refreshScenarioProfile() {
    const nextStudentId = document.getElementById('profile-id')?.textContent?.trim() ?? '';
    if (nextStudentId === activeScenarioStudentId) return;

    activeScenarioStudentId = nextStudentId;
    savedScenarioIds = getSavedScenarioIds(getScenarioStorage(), nextStudentId);
    scenarioProgress = nextStudentId
      ? loadStudentScenarioProgress(getScenarioStorage(), nextStudentId, activeScenarioId)
      : null;
    scenarioChoiceId = scenarioProgress?.choiceId ?? '';
    scenarioOpportunityResponse = scenarioProgress
      ? (scenarioProgress.opportunityAccepted ? 'accept' : 'skip')
      : '';
    scenarioMessage = '';
    scenarioMessageIsError = false;
  }

  function clearScenarioMessage() {
    scenarioMessage = '';
    scenarioMessageIsError = false;
  }

  function selectScenario(scenarioId) {
    if (!SHARED_SCENARIOS.some(({ id }) => id === scenarioId) || scenarioId === activeScenarioId) return;

    activeScenarioId = scenarioId;
    scenarioProgress = activeScenarioStudentId
      ? loadStudentScenarioProgress(getScenarioStorage(), activeScenarioStudentId, activeScenarioId)
      : null;
    scenarioChoiceId = scenarioProgress?.choiceId ?? '';
    scenarioOpportunityResponse = scenarioProgress
      ? (scenarioProgress.opportunityAccepted ? 'accept' : 'skip')
      : '';
    clearScenarioMessage();
  }

  async function saveScenario(event) {
    event.preventDefault();
    if (!activeScenarioStudentId) {
      scenarioMessage = 'No active local profile was found. Choose a profile, then try again.';
      scenarioMessageIsError = true;
      return;
    }

    if (!scenarioChoiceId || !['accept', 'skip'].includes(scenarioOpportunityResponse)) {
      scenarioMessage = 'Choose a first step and decide whether to use the opportunity before saving.';
      scenarioMessageIsError = true;
      return;
    }

    scenarioSaving = true;
    const result = saveStudentScenarioProgress(
      getScenarioStorage(),
      activeScenarioStudentId,
      scenarioChoiceId,
      scenarioOpportunityResponse === 'accept',
      activeScenarioId
    );
    scenarioSaving = false;

    if (!result.ok) {
      scenarioMessage = result.error === 'Browser storage is not available.'
        ? 'This browser does not allow local saving. Enable browser storage and try again; no financial records were changed.'
        : `${result.error} Refresh the page and try again. If it continues, the saved scenario data may need repair.`;
      scenarioMessageIsError = true;
      return;
    }

    scenarioProgress = result.progress;
    savedScenarioIds = getSavedScenarioIds(getScenarioStorage(), activeScenarioStudentId);
    scenarioMessage = 'Saved for this profile in this browser. Your wallet, savings, and activity are unchanged.';
    scenarioMessageIsError = false;
    await tick();
    document.getElementById('shared-scenario-outcome-title')?.focus({ preventScroll: true });
    document.getElementById('shared-scenario-outcome')?.scrollIntoView({ block: 'start' });
  }

  onMount(() => {
    const root = document.getElementById('overview-page');
    if (!root) return;

    let animationFrame = 0;
    let lastSignature = '';
    const refresh = () => {
      animationFrame = 0;
      const latest = readCurrentBudget(root);
      if (latest && latest.signature !== lastSignature) {
        lastSignature = latest.signature;
        currentBudget = latest;
      }
      refreshScenarioProfile();
    };
    const queueRefresh = () => {
      if (!animationFrame) animationFrame = requestAnimationFrame(refresh);
    };
    const isBudgetSource = (target) => {
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      return Boolean(element?.closest('#economy-take-home, #economy-net-flow, [data-cash-cushion-value]'));
    };
    // The local persona controller owns financial state; observe only its displayed profile ID.
    const profileIdElement = document.getElementById('profile-id');
    const observer = new MutationObserver((records) => {
      const valueChanged = records.some((record) => isBudgetSource(record.target));
      const cushionAdded = records.some((record) => [...record.addedNodes].some((node) =>
        node.nodeType === Node.ELEMENT_NODE
          && (node.matches('.cash-cushion-card') || node.querySelector('.cash-cushion-card'))
      ));
      const profileChanged = records.some((record) => profileIdElement
        && (record.target === profileIdElement || profileIdElement.contains(record.target)));
      if (valueChanged || cushionAdded || profileChanged) queueRefresh();
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    if (profileIdElement) observer.observe(profileIdElement, { subtree: true, childList: true, characterData: true });
    queueRefresh();

    return () => {
      observer.disconnect();
      if (animationFrame) cancelAnimationFrame(animationFrame);
    };
  });

  $: budgetStressResult = currentBudget
    ? simulateMonthlyBudgetStress({
      monthlyPolicy: currentBudget.monthlyPolicy,
      incomeReductionBps: incomeReductionPercent * 100,
      billIncreaseBps: billIncreasePercent * 100,
      reserveCents: currentBudget.reserveCents
    })
    : null;
  $: budgetStressSummary = budgetStressResult ? describeScenario(budgetStressResult) : '';
  $: activeScenario = SHARED_SCENARIOS.find(({ id }) => id === activeScenarioId) ?? SHARED_SCENARIO;
  $: scenarioOpportunity = getStudentOpportunity(activeScenarioStudentId, activeScenario.id);
  $: savedScenarioChoice = activeScenario.choices.find(({ id }) => id === scenarioProgress?.choiceId) ?? null;
  $: scenarioTwist = scenarioProgress && activeScenarioStudentId
    ? resolveStudentTwist(activeScenarioStudentId, scenarioProgress.choiceId, scenarioProgress.opportunityAccepted, activeScenario.id)
    : null;
  $: scenarioReflectionPrompt = scenarioProgress && scenarioTwist
    ? buildScenarioReflectionPrompt(scenarioProgress.choiceId, scenarioProgress.opportunityAccepted, scenarioTwist.id, activeScenario.id)
    : null;
</script>

<section class="portal-page" id="overview-page" data-portal-page="overview" aria-label="Overview">
  <OnboardingWelcome bind:active={onboardingActive} />
  <div id="overview-simulator" class="overview-simulator" hidden={onboardingActive}>
  <div class="dashboard-head page-heading">
    <div class="page-heading-copy">
      <p class="page-kicker">Home · local learning simulation</p>
      <h1 tabindex="-1">Welcome, <span id="member-name">Student</span></h1>
      <p class="dashboard-context"><strong id="club-label">Business &amp; Finance Club · learning simulation</strong><span class="dashboard-context-tail"><span class="dashboard-context-separator" aria-hidden="true">·</span><span id="portal-summary">Fictional data for this browser only.</span></span></p>
    </div>
    <span class="pill" id="role-pill">Member · local</span>
  </div>
  <section class="mh-balance" aria-label="Fictional local balances">
    <p class="mh-balance__label" id="wallet-label">Local wallet · fictional balance</p>
    <p class="mh-balance__value tnum" id="wallet-balance">◈1,500.00</p>
    <p class="mh-balance__caption" id="wallet-caption">Fictional Orbs saved only in this browser</p>
    <p class="mh-balance__detail"><span id="savings-label">Local savings</span><strong class="tnum" id="savings-balance">◈0.00</strong><span id="savings-caption">Fictional practice balance · not a real account</span></p>
    <div class="mh-budget" aria-labelledby="overview-budget-title">
      <div class="mh-budget__head">
        <span class="mh-budget__label" id="overview-budget-title">Monthly bills</span>
        <span class="mh-budget__value tnum" id="overview-budget-share">Loading estimate</span>
      </div>
      <div class="mh-budget__track" id="overview-budget-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="Monthly bills compared with take-home pay">
        <span class="mh-budget__fill" id="overview-budget-fill" data-state="within" style="width: 0%"></span>
      </div>
    </div>
  </section>

  <section class="panel overview-recent-activity" id="overview-recent-activity" aria-labelledby="overview-recent-activity-title">
    <div class="overview-block-heading">
      <p class="overview-block-kicker">YOUR LOCAL ACTIVITY</p>
      <h2 id="overview-recent-activity-title">Recent activity</h2>
      <p class="overview-block-copy">A quick look at the latest practice changes for this profile.</p>
    </div>
    <div id="overview-recent-activity-list"></div>
  </section>

  <section class="overview-area-previews" id="overview-area-previews" aria-labelledby="overview-area-previews-title">
    <div class="overview-block-heading">
      <p class="overview-block-kicker">KEEP EXPLORING</p>
      <h2 id="overview-area-previews-title">Your next areas</h2>
      <p class="overview-block-copy">Small previews from the same browser-local learning profile.</p>
    </div>
    <div class="overview-area-previews__grid">
      <article class="overview-area-preview overview-area-preview--savings" aria-labelledby="overview-savings-preview-title">
        <div class="overview-area-preview__identity">
          <span class="overview-area-preview__mark" aria-hidden="true">S</span>
          <div>
            <p class="overview-area-preview__eyebrow">SAVINGS</p>
            <h3 id="overview-savings-preview-title">Savings practice</h3>
          </div>
        </div>
        <p class="overview-area-preview__value tnum" id="overview-savings-preview-value">◈0.00</p>
        <p class="overview-area-preview__note" id="overview-savings-preview-note">Fictional savings in this browser.</p>
        <button class="btn btn-secondary" type="button" data-portal-target="savings">Explore Savings</button>
      </article>
      <article class="overview-area-preview overview-area-preview--investing" aria-labelledby="overview-investing-preview-title">
        <div class="overview-area-preview__identity">
          <span class="overview-area-preview__mark" aria-hidden="true">I</span>
          <div>
            <p class="overview-area-preview__eyebrow">INVESTING</p>
            <h3 id="overview-investing-preview-title">Classroom market</h3>
          </div>
        </div>
        <p class="overview-area-preview__value tnum" id="overview-investing-preview-value">◈0.00</p>
        <p class="overview-area-preview__note" id="overview-investing-preview-note">No practice shares yet.</p>
        <button class="btn btn-secondary" type="button" data-portal-target="investing">Explore Investing</button>
      </article>
    </div>
  </section>

  <nav class="overview-section-nav" aria-label="Overview sections">
    <a class="btn btn-secondary" href="#shared-scenario-title">Shared scenarios</a>
    <a class="btn btn-secondary" href="#economy-title">Monthly cash flow</a>
    <a class="btn btn-secondary" href="#budget-stress-title">Budget stress test</a>
    <a class="btn btn-secondary" href="#wallet-actions-title">Wallet actions</a>
  </nav>

  <section class="panel economy-card shared-scenario-card" id="shared-scenario-card" aria-labelledby="shared-scenario-title">
    <div class="economy-heading shared-scenario-heading">
      <div>
        <h2 id="shared-scenario-title">Shared scenarios, separate plans</h2>
        <p class="card-intro">Everyone gets the same prompt, but each profile saves its own plan. You choose the first step and whether to use the opportunity. A repeatable, profile-specific day-of twist adds a luck factor.</p>
      </div>
      <span class="pill economy-policy-label">Fictional · no real money</span>
    </div>

    <div class="shared-scenario-picker" role="group" aria-label="Choose a shared finance scenario">
      {#each SHARED_SCENARIOS as scenario (scenario.id)}
        <button
          class="shared-scenario-option"
          class:shared-scenario-option--active={activeScenarioId === scenario.id}
          data-scenario-select={scenario.id}
          type="button"
          aria-pressed={activeScenarioId === scenario.id}
          onclick={() => selectScenario(scenario.id)}
        >
          <span>{scenario.title}</span>
          {#if savedScenarioIds.includes(scenario.id)}<span class="shared-scenario-saved">Saved</span>{/if}
        </button>
      {/each}
    </div>

    <div class="shared-scenario-context">
      <div class="shared-scenario-prompt-copy">
        <h3>{activeScenario.title}</h3>
        <p class="shared-scenario-prompt" id="shared-scenario-prompt">{activeScenario.prompt}</p>
        <p class="shared-scenario-lesson">{activeScenario.lesson}</p>
      </div>
      {#if scenarioOpportunity}
        <section class="shared-scenario-opportunity" aria-labelledby="shared-scenario-opportunity-title">
          <h3 id="shared-scenario-opportunity-title">Your profile’s opportunity</h3>
          <p><strong>{scenarioOpportunity.title}</strong></p>
          <p>{scenarioOpportunity.description}</p>
        </section>
      {:else}
        <section class="shared-scenario-opportunity" aria-labelledby="shared-scenario-opportunity-title">
          <h3 id="shared-scenario-opportunity-title">Your profile’s opportunity</h3>
          <p>Waiting for an active local profile. Choose a profile in the Profile area to begin.</p>
        </section>
      {/if}
    </div>

    <details class="tool-disclosure shared-scenario-disclosure" open={Boolean(scenarioProgress)}>
      <summary>
        <span class="tool-disclosure-mark" aria-hidden="true">1</span>
        <span class="tool-disclosure-copy">
          <strong>Plan your response</strong>
          <small>Choose a first step and whether to use this profile’s opportunity.</small>
        </span>
        <span class="tool-disclosure-meta">Saved locally</span>
        <span class="tool-disclosure-chevron" aria-hidden="true"></span>
      </summary>
    <form class="shared-scenario-form" id="shared-scenario-form" onsubmit={saveScenario}>
      <div class="shared-scenario-form-grid">
        <fieldset class="shared-scenario-fieldset">
          <legend>Choose your first step</legend>
          <div class="shared-scenario-choice-list">
            {#each activeScenario.choices as choice}
              <label class="shared-scenario-choice" class:shared-scenario-choice--selected={scenarioChoiceId === choice.id}>
                <input
                  id={`shared-scenario-choice-${choice.id}`}
                  type="radio"
                  name="scenario-choice"
                  value={choice.id}
                  bind:group={scenarioChoiceId}
                  required
                  onchange={clearScenarioMessage}
                >
                <span class="shared-scenario-choice-copy">
                  <strong>{choice.label}</strong>
                  <small>{choice.description}</small>
                  <small class="shared-scenario-choice-tradeoff"><strong>Trade-off:</strong> {choice.tradeoff}</small>
                </span>
              </label>
            {/each}
          </div>
        </fieldset>

        <fieldset class="shared-scenario-fieldset">
          <legend>Use the opportunity?</legend>
          <p class="shared-scenario-field-help">Choose Yes or No. Skipping the opportunity is fine, but you must record that decision to see an outcome.</p>
          <div class="shared-scenario-choice-list">
            <label class="shared-scenario-choice" class:shared-scenario-choice--selected={scenarioOpportunityResponse === 'accept'}>
              <input
                id="shared-scenario-opportunity-accept"
                type="radio"
                name="scenario-opportunity"
                value="accept"
                bind:group={scenarioOpportunityResponse}
                required
                onchange={clearScenarioMessage}
              >
              <span class="shared-scenario-choice-copy">
                <strong>Yes, use it</strong>
                <small>Work the opportunity into your plan.</small>
              </span>
            </label>
            <label class="shared-scenario-choice" class:shared-scenario-choice--selected={scenarioOpportunityResponse === 'skip'}>
              <input
                id="shared-scenario-opportunity-skip"
                type="radio"
                name="scenario-opportunity"
                value="skip"
                bind:group={scenarioOpportunityResponse}
                required
                onchange={clearScenarioMessage}
              >
              <span class="shared-scenario-choice-copy">
                <strong>No, keep my plan as is</strong>
                <small>Skip the offer and see how your current approach plays out.</small>
              </span>
            </label>
          </div>
        </fieldset>
      </div>

      <div class="shared-scenario-actions">
        <button class="btn btn-primary" id="shared-scenario-save" type="submit" disabled={!activeScenarioStudentId || scenarioSaving || !scenarioChoiceId || !['accept', 'skip'].includes(scenarioOpportunityResponse)}>
          {scenarioSaving ? 'Saving…' : 'Save and see outcome'}
        </button>
        {#if !scenarioChoiceId || !['accept', 'skip'].includes(scenarioOpportunityResponse)}
          <p class="muted small" id="shared-scenario-missing">Two choices are still open: pick a first step and decide whether to use the opportunity.</p>
        {/if}
        <p class="shared-scenario-local-note" id="shared-scenario-local-note">Saved only for this profile in this browser. Your wallet, savings, and activity stay unchanged.</p>
      </div>
      <p class="form-message shared-scenario-message" id="shared-scenario-message" class:error={scenarioMessageIsError} class:success={!!scenarioMessage && !scenarioMessageIsError} role="status" aria-live="polite" aria-atomic="true">{scenarioMessage}</p>
    </form>
    </details>

    {#if scenarioProgress && savedScenarioChoice && scenarioOpportunity && scenarioTwist}
      <section class="shared-scenario-outcome" id="shared-scenario-outcome" aria-labelledby="shared-scenario-outcome-title">
        <div class="shared-scenario-outcome-heading">
          <h3 id="shared-scenario-outcome-title" tabindex="-1">Your saved outcome</h3>
          <span class="pill">Profile-specific</span>
        </div>
        <p><strong>First step:</strong> {savedScenarioChoice.label}</p>
        <p><strong>Opportunity:</strong> {scenarioProgress.opportunityAccepted ? 'Used' : 'Skipped'} · {scenarioOpportunity.title}</p>
        <div class="shared-scenario-outcome-twist">
          <strong>{scenarioTwist.title}</strong>
          <p>{scenarioTwist.description}</p>
        </div>
        <p class="shared-scenario-reflection">{scenarioReflectionPrompt}</p>
        <p class="shared-scenario-outcome-note">This repeatable twist belongs to the selected profile, choice, and opportunity response. Save a different plan to try another path.</p>
      </section>
    {/if}
  </section>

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

  <section class="panel economy-card budget-stress-card" aria-labelledby="budget-stress-title">
    <div class="economy-heading">
      <div>
        <p class="economy-kicker">HOUSEHOLD BUDGET · FICTIONAL SCENARIO</p>
        <h2 id="budget-stress-title">Stress-test your monthly budget</h2>
        <p class="card-intro">Try a recurring income drop and higher bills to see how the current local reserve could cover a shortfall.</p>
      </div>
      <span class="pill economy-policy-label">Read-only estimate</span>
    </div>

    <div class="budget-stress-controls" aria-label="Adjust fictional budget stress assumptions">
      <div class="property-case budget-stress-control">
        <div class="budget-stress-control-heading">
          <label for="budget-stress-income">Take-home pay reduction</label>
          <output class="tnum" for="budget-stress-income"><span>{incomeReductionPercent}%</span></output>
        </div>
        <input class="budget-stress-range" id="budget-stress-income" type="range" min="0" max="100" step="5" bind:value={incomeReductionPercent}>
        <p class="muted small">Applied to the current monthly take-home amount.</p>
      </div>
      <div class="property-case budget-stress-control">
        <div class="budget-stress-control-heading">
          <label for="budget-stress-bills">Monthly bills increase</label>
          <output class="tnum" for="budget-stress-bills"><span>{billIncreasePercent}%</span></output>
        </div>
        <input class="budget-stress-range" id="budget-stress-bills" type="range" min="0" max="200" step="5" bind:value={billIncreasePercent}>
        <p class="muted small">Applied to current monthly household bills.</p>
      </div>
    </div>

    <p class="muted small">Quick fictional practice scenarios · temporary only; nothing is saved.</p>
    <div class="economy-setup-actions" role="group" aria-label="Temporary fictional budget scenarios">
      {#each budgetStressPresets as preset}
        <button
          class="btn btn-secondary"
          type="button"
          aria-label={`Apply ${preset.name}: ${preset.label}`}
          aria-pressed={incomeReductionPercent === preset.incomeReductionPercent && billIncreasePercent === preset.billIncreasePercent}
          onclick={() => applyBudgetStressPreset(preset)}
        >{preset.label}</button>
      {/each}
    </div>

    {#if budgetStressResult}
      <div class="economy-forecast-heading">
        <h3 id="budget-stress-results-title">Projected month under this scenario</h3>
        <span class="muted small"><span class="tnum">{incomeReductionPercent}%</span> less pay · <span class="tnum">{billIncreasePercent}%</span> higher bills</span>
      </div>
      <dl class="economy-metrics" aria-labelledby="budget-stress-results-title">
        <div class="economy-metric">
          <dt>Current take-home pay</dt>
          <dd class="tnum">{formatOrbCents(budgetStressResult.baselineNetPayCents)}</dd>
        </div>
        <div class="economy-metric">
          <dt>Current monthly bills</dt>
          <dd class="tnum">{formatOrbCents(budgetStressResult.baselineBillsCents)}</dd>
        </div>
        <div class="economy-metric">
          <dt>Available reserve</dt>
          <dd class="tnum">{formatOrbCents(budgetStressResult.reserveCents)}</dd>
        </div>
        <div class="economy-metric">
          <dt>Stressed take-home pay</dt>
          <dd class="tnum">{formatOrbCents(budgetStressResult.stressedNetPayCents)}</dd>
        </div>
        <div class="economy-metric">
          <dt>Stressed monthly bills</dt>
          <dd class="tnum">{formatOrbCents(budgetStressResult.stressedBillsCents)}</dd>
        </div>
        <div class="economy-metric economy-net-metric" data-sign={budgetStressResult.status === 'shortfall' ? 'negative' : 'positive'}>
          <dt>Stressed monthly cash flow</dt>
          <dd class="tnum">{formatSignedOrbCents(budgetStressResult.monthlyCashFlowCents)}</dd>
        </div>
        <div class="economy-metric">
          <dt>Reserve runway</dt>
          <dd class="tnum">{formatRunway(budgetStressResult)}</dd>
        </div>
      </dl>
      <p class="status-box budget-stress-summary" role="status" aria-live="polite">{budgetStressSummary}</p>
    {:else}
      <p class="status-box budget-stress-summary" role="status">Waiting for the current fictional monthly estimate and cash cushion to load.</p>
    {/if}

    <p class="economy-policy-note">The reserve uses the Overview’s available wallet and savings not assigned to goals. The scenario repeats the same monthly shock; it excludes future income changes, business cash, and investments. Sliders are temporary and change no balances or saved state. {BUDGET_STRESS_POLICY_NOTE}</p>
  </section>

  <div class="section-title"><h2 id="wallet-actions-title">Wallet actions</h2><span class="muted small" id="wallet-actions-help">Actions update fictional simulation balances in this browser.</span></div>
  <div class="grid cards-two">
    <form class="panel form-card" id="transfer-form" novalidate>
      <h3 id="transfer-title">Record a practice transfer</h3>
      <div class="card-intro" id="transfer-intro">Choose a fictional simulation profile and amount. The change stays in this browser and is not sent to anyone.</div>
      <div class="field">
        <label for="recipient-id">Simulation recipient</label>
        <select class="control" id="recipient-id" name="recipient" aria-describedby="recipient-help" required>
          <option value="">Choose a simulation profile</option>
          <option value="sample-jordan">Sample Jordan · sample-jordan</option>
          <option value="sample-riley">Sample Riley · sample-riley</option>
        </select>
        <span class="muted small" id="recipient-help">These are fictional simulation profiles, not club members or accounts.</span>
      </div>
      <div class="field mh-amount-field">
        <label for="transfer-amount">Amount (fictional Orbs)</label>
        <div class="mh-amount-entry">
          <span class="mh-amount-entry__prefix" aria-hidden="true">$</span>
          <input class="control tnum mh-amount-entry__value" id="transfer-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-describedby="transfer-amount-help">
        </div>
        <span class="muted small" id="transfer-amount-help">Practice Orbs only; no real payment is sent.</span>
        <div class="mh-keypad" data-amount-keypad data-keypad-target="transfer-amount" role="group" aria-label="Amount keypad for practice transfer">
          <button class="mh-key" type="button" data-key="1">1</button><button class="mh-key" type="button" data-key="2">2</button><button class="mh-key" type="button" data-key="3">3</button>
          <button class="mh-key" type="button" data-key="4">4</button><button class="mh-key" type="button" data-key="5">5</button><button class="mh-key" type="button" data-key="6">6</button>
          <button class="mh-key" type="button" data-key="7">7</button><button class="mh-key" type="button" data-key="8">8</button><button class="mh-key" type="button" data-key="9">9</button>
          <button class="mh-key" type="button" data-key="decimal" aria-label="Enter decimal point">.</button><button class="mh-key" type="button" data-key="0">0</button><button class="mh-key" type="button" data-key="backspace" aria-label="Delete last digit">⌫</button>
        </div>
      </div>
      <div class="field">
        <label for="transfer-note">Note</label>
        <input class="control" id="transfer-note" name="note" maxlength="240" placeholder="Optional">
      </div>
      <button class="btn btn-primary full mh-primary-action" type="submit" id="transfer-button">Transfer</button>
      <div class="form-message mh-status-message" id="transfer-message" role="status" aria-live="polite" aria-atomic="true"></div>
    </form>

    <form class="panel form-card" id="move-form" novalidate>
      <h3 id="move-title">Move between wallet and savings</h3>
      <div class="card-intro" id="move-intro">Move fictional Orbs between this local wallet and savings balance. The change stays in this browser.</div>
      <div class="field">
        <label for="move-direction">Direction</label>
        <select class="control" id="move-direction" name="direction">
          <option value="wallet_to_savings">Wallet → Savings</option>
          <option value="savings_to_wallet">Savings → Wallet</option>
        </select>
      </div>
      <div class="field mh-amount-field">
        <label for="move-amount">Amount (fictional Orbs)</label>
        <div class="mh-amount-entry">
          <span class="mh-amount-entry__prefix" aria-hidden="true">$</span>
          <input class="control tnum mh-amount-entry__value" id="move-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-describedby="move-amount-help">
        </div>
        <span class="muted small" id="move-amount-help">Practice Orbs only; no real payment is sent.</span>
        <div class="mh-keypad" data-amount-keypad data-keypad-target="move-amount" role="group" aria-label="Amount keypad for wallet and savings move">
          <button class="mh-key" type="button" data-key="1">1</button><button class="mh-key" type="button" data-key="2">2</button><button class="mh-key" type="button" data-key="3">3</button>
          <button class="mh-key" type="button" data-key="4">4</button><button class="mh-key" type="button" data-key="5">5</button><button class="mh-key" type="button" data-key="6">6</button>
          <button class="mh-key" type="button" data-key="7">7</button><button class="mh-key" type="button" data-key="8">8</button><button class="mh-key" type="button" data-key="9">9</button>
          <button class="mh-key" type="button" data-key="decimal" aria-label="Enter decimal point">.</button><button class="mh-key" type="button" data-key="0">0</button><button class="mh-key" type="button" data-key="backspace" aria-label="Delete last digit">⌫</button>
        </div>
      </div>
      <button class="btn btn-secondary full mh-primary-action" type="submit" id="move-button">Move</button>
      <div class="form-message mh-status-message" id="move-message" role="status" aria-live="polite" aria-atomic="true"></div>
    </form>

    <form class="panel form-card" id="banking-panel">
      <h3 id="banking-title">Fictional banking practice</h3>
      <div class="card-intro" id="banking-intro">Explore a fictional loan with its full cost in plain language. Requests stay pending review; no Orbs are granted automatically.</div>
      <div id="banking-body"></div>
      <div class="mh-status-message" id="banking-status" role="status" aria-live="polite" aria-atomic="true"></div>
      <div class="form-message" id="banking-message" role="status" aria-live="polite"></div>
    </form>

    <form class="panel form-card" id="life-event-form">
      <h3 id="life-event-title">This month’s fictional life event</h3>
      <div class="card-intro" id="life-event-description">Events belong to this profile only and stay in this browser.</div>
      <fieldset class="field" id="life-event-choices" aria-label="Fictional event choices"></fieldset>
      <p class="card-intro" id="life-event-preview" role="status" aria-live="polite" hidden></p>
      <button class="btn btn-primary full" type="submit" id="life-event-submit">Resolve event</button>
      <div class="form-message" id="life-event-message" role="status" aria-live="polite"></div>
    </form>
  </div>
  </div>
</section>

<style>
  .budget-stress-controls {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-top: 16px;
  }

  .budget-stress-control {
    display: grid;
    align-content: start;
    gap: 8px;
  }

  .budget-stress-control-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }

  .budget-stress-control-heading label {
    color: var(--color-text);
    font-size: var(--font-size-sm);
    font-weight: 720;
  }

  .budget-stress-control-heading output {
    color: var(--color-text-accent);
    font-family: var(--font-financial);
    font-variant-numeric: tabular-nums;
    font-feature-settings: var(--numeric-features);
    font-weight: 760;
  }

  .budget-stress-range {
    width: 100%;
    min-height: 44px;
    margin: 0;
    accent-color: var(--color-text-accent);
  }

  .budget-stress-control p {
    margin: 0;
  }

  .budget-stress-summary {
    margin: 12px 0 0;
    font-size: var(--font-size-sm);
    line-height: 1.5;
  }

  .overview-section-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 20px 0 24px;
  }

  #economy-title,
  #budget-stress-title,
  #shared-scenario-title {
    scroll-margin-top: 96px;
  }

  .shared-scenario-card {
    display: grid;
    gap: 18px;
  }

  .shared-scenario-heading {
    align-items: flex-start;
    gap: 16px;
  }

  .shared-scenario-heading > div {
    min-width: 0;
    max-width: 72ch;
  }

  .shared-scenario-heading h2 {
    margin: 0;
  }

  .shared-scenario-heading .card-intro {
    margin: 8px 0 0;
  }

  .shared-scenario-picker {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .shared-scenario-option {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 10px 14px;
    border: 1px solid var(--color-border-strong);
    border-radius: 10px;
    background: var(--color-surface-raised);
    color: var(--color-text);
    font: inherit;
    font-weight: 700;
    line-height: 1.3;
    text-align: center;
    cursor: pointer;
    transition: background-color 180ms cubic-bezier(.2, .75, .25, 1), border-color 180ms cubic-bezier(.2, .75, .25, 1), color 180ms cubic-bezier(.2, .75, .25, 1), transform 120ms cubic-bezier(.2, .75, .25, 1);
  }

  .shared-scenario-option:hover {
    background: var(--color-surface-raised);
    border-color: var(--color-text-accent);
  }

  .shared-scenario-saved {
    margin-left: 8px;
    font-size: 0.75rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .shared-scenario-option[aria-pressed="true"] {
    background: var(--color-accent-soft);
    border-color: var(--color-accent-line);
    color: var(--color-text-accent);
  }

  .shared-scenario-option:active {
    transform: translateY(1px);
  }

  .shared-scenario-context,
  .shared-scenario-form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    align-items: start;
  }

  .shared-scenario-prompt-copy {
    display: grid;
    max-width: 68ch;
    gap: 8px;
  }

  .shared-scenario-prompt-copy h3,
  .shared-scenario-opportunity h3,
  .shared-scenario-outcome h3 {
    margin: 0;
    font-size: var(--font-size-md);
  }

  .shared-scenario-prompt,
  .shared-scenario-lesson,
  .shared-scenario-opportunity p,
  .shared-scenario-outcome > p {
    margin: 0;
    line-height: 1.55;
  }

  .shared-scenario-prompt {
    color: var(--color-text);
  }

  .shared-scenario-lesson,
  .shared-scenario-field-help,
  .shared-scenario-local-note,
  .shared-scenario-outcome-note {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.5;
  }

  .shared-scenario-opportunity {
    display: grid;
    gap: 8px;
    min-width: 0;
    padding: 14px 16px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-surface-raised);
  }

  .shared-scenario-disclosure {
    margin-bottom: 0;
    background: var(--color-surface-quiet);
  }

  .shared-scenario-disclosure > .shared-scenario-form {
    padding: 16px;
  }

  .shared-scenario-form {
    display: grid;
    gap: 14px;
  }

  .shared-scenario-fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .shared-scenario-fieldset legend {
    margin-bottom: 6px;
    color: var(--color-text);
    font-weight: 720;
  }

  .shared-scenario-field-help {
    margin: 0 0 6px;
  }

  .shared-scenario-choice-list {
    display: grid;
  }

  .shared-scenario-choice {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr);
    align-items: start;
    gap: 12px;
    min-height: 50px;
    padding: 12px 10px;
    border-bottom: 1px solid var(--color-border);
    color: var(--color-text);
    cursor: pointer;
  }

  .shared-scenario-choice:hover {
    background: var(--color-surface-raised);
  }

  .shared-scenario-choice:focus-within {
    outline: 3px solid var(--color-focus-ring);
    outline-offset: 3px;
  }

  .shared-scenario-choice--selected {
    border-radius: 10px;
    border-bottom-color: transparent;
    background: var(--color-accent-soft);
  }

  .shared-scenario-choice input {
    width: 20px;
    height: 20px;
    margin: 1px 0 0;
    accent-color: var(--color-text-accent);
  }

  .shared-scenario-choice-copy {
    display: grid;
    gap: 4px;
  }

  .shared-scenario-choice-copy strong {
    font-size: var(--font-size-sm);
    font-weight: 720;
  }

  .shared-scenario-choice-copy small {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.45;
  }

  .shared-scenario-actions {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    margin-top: 2px;
  }

  .shared-scenario-local-note {
    max-width: 70ch;
    margin: 0;
  }

  .shared-scenario-message {
    min-height: 22px;
    margin: 0;
  }

  .shared-scenario-outcome {
    display: grid;
    gap: 10px;
    margin: 0;
    scroll-margin-block: 88px;
    padding-top: 16px;
    border-top: 1px solid var(--color-border);
  }

  #shared-scenario-outcome-title:focus-visible {
    border-radius: 3px;
    outline: 3px solid var(--color-focus-ring);
    outline-offset: 3px;
  }

  .shared-scenario-outcome-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .shared-scenario-outcome-twist {
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--color-surface-raised);
  }

  .shared-scenario-outcome-twist p {
    margin: 4px 0 0;
    color: var(--color-text-muted);
    line-height: 1.5;
  }

  .shared-scenario-reflection {
    max-width: 72ch;
    margin: 0;
    line-height: 1.55;
  }

  .shared-scenario-outcome-note {
    margin: 0;
  }

  .shared-scenario-message.error {
    color: var(--color-negative);
  }

  .shared-scenario-message.success {
    color: var(--color-positive);
  }

  @media (max-width: 760px) {
    .shared-scenario-context,
    .shared-scenario-form-grid {
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
    }

    #budget-stress-title {
      scroll-margin-top: 0px;
    }
  }

  @media (max-width: 560px) {
    .budget-stress-controls {
      grid-template-columns: minmax(0, 1fr);
    }

    .shared-scenario-disclosure > .shared-scenario-form {
      padding: 14px;
    }

    .shared-scenario-heading {
      align-items: flex-start;
      flex-direction: column;
    }

    .shared-scenario-picker {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }

    .shared-scenario-option {
      justify-content: flex-start;
      text-align: left;
    }

    .shared-scenario-actions {
      align-items: stretch;
      flex-direction: column;
      gap: 10px;
    }

    .shared-scenario-actions .btn {
      width: 100%;
    }
  }
</style>
