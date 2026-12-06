<script>
  import { onMount, tick } from 'svelte';
  import {
    ACCENTS, BOROUGHS, CAREERS, GOALS, LEARNING_INTERESTS, NEIGHBORHOODS,
    activeMemberIdFromDemo, createPracticeProfile, loadOnboardingState,
    lookPreferencesForOnboarding, saveOnboardingState
  } from '../features/onboarding/store.js';
  import { applyPreferences } from '../features/look-studio/apply.js';
  import { applyResolvedMode, resolveSystemMode } from '../features/look-studio/system-mode.js';
  import { loadPreferences, savePreferences } from '../features/look-studio/store.js';

  let { active = $bindable(false) } = $props();

  const STAGES = Object.freeze(['welcome', 'personalization', 'goals', 'preferences', 'review']);
  const STEP_FOR_STAGE = Object.freeze({ welcome: 1, personalization: 2, goals: 3, preferences: 4, review: 5, complete: 5 });
  // Keep the server-rendered surface useful before hydration: these mirror the
  // fixture options in the top bar, minus the Admin-only bypass.
  const INITIAL_PROFILE_CATALOG = Object.freeze([
    { id: 'test-student', label: 'Student view', kind: 'fixture' },
    { id: 'sample-jordan', label: 'Sample Jordan (practice)', kind: 'fixture' },
    { id: 'sample-riley', label: 'Sample Riley (practice)', kind: 'fixture' },
    { id: 'sample-casey', label: 'Sample Casey (practice)', kind: 'fixture' }
  ]);
  const profileIdFor = (memberId) => {
    const id = String(memberId ?? 'test-student');
    return id.startsWith('practice-') ? id : `practice-${id}`;
  };

  let currentMemberId = $state('test-student');
  let activeStage = $state('welcome');
  let hasLoadedMember = $state(false);
  let alias = $state('');
  let goals = $state([]);
  let interests = $state([]);
  let boroughs = $state([]);
  let neighborhoods = $state([]);
  let careers = $state([]);
  let accent = $state('gold');
  let mode = $state('dark');
  let appearanceTouched = $state(false);
  let aliasError = $state('');
  let message = $state('');
  let messageIsError = $state(false);
  let saveState = $state('ready');
  let savedProfile = $state(null);
  let volatileDrafts = $state({});
  let profileCatalog = $state([...INITIAL_PROFILE_CATALOG]);
  let pendingProfileId = $state('test-student');
  let recoveryOpen = $state(false);
  let resetArmed = $state(false);
  let resetNotice = $state('');
  let resetNoticeIsError = $state(false);
  let onboardingResetRequested = false;
  let resetInFlight = false;
  let systemReducedMotion = $state(false);
  let lookMotion = $state('standard');
  let completionMotion = $state(false);
  let dialogElement = $state(null);
  let lastFocusedStage = null;
  let lastFocusedProfileId = null;

  const isStudentView = $derived(currentMemberId !== 'test-admin');
  const availableNeighborhoods = $derived(NEIGHBORHOODS.filter((item) => boroughs.includes(item.borough)));
  const activeAccent = $derived(ACCENTS.find((item) => item.id === accent) ?? ACCENTS[0]);
  const currentStepNumber = $derived(STEP_FOR_STAGE[activeStage] ?? 5);
  const reducedMotion = $derived(systemReducedMotion || lookMotion === 'reduced');
  const fixtureProfiles = $derived(profileCatalog.filter((item) => item.kind === 'fixture'));
  const localProfiles = $derived(profileCatalog.filter((item) => item.kind === 'local'));

  function activeMemberId() {
    try {
      return activeMemberIdFromDemo()
        ?? document.getElementById('demo-persona-select')?.value
        ?? 'test-student';
    } catch {
      return 'test-student';
    }
  }

  // The top-bar select is the controller's canonical list of switchable
  // simulation members. Mirror it here, minus the Admin fixture, so a gated
  // student can recover or switch profiles without reaching the blocked shell.
  function refreshProfileCatalog() {
    const select = typeof document === 'undefined' ? null : document.getElementById('demo-persona-select');
    const options = select ? [...select.options] : [];
    const catalog = options
      .filter((option) => option.value && option.value !== 'test-admin')
      .map((option) => ({
        id: option.value,
        label: option.textContent?.trim() || option.value,
        kind: option.value.startsWith('practice-') ? 'local' : 'fixture'
      }));
    if (currentMemberId && currentMemberId !== 'test-admin' && !catalog.some((item) => item.id === currentMemberId)) {
      catalog.unshift({ id: currentMemberId, label: 'Current local profile', kind: 'local' });
    }
    profileCatalog = catalog;
    pendingProfileId = catalog.some((item) => item.id === currentMemberId)
      ? currentMemberId
      : (catalog[0]?.id ?? '');
  }

  function stageForStep(value) {
    const step = Math.min(5, Math.max(1, Math.trunc(Number(value) || 1)));
    return STAGES[step - 1] ?? 'welcome';
  }

  function clearNotice() {
    message = '';
    messageIsError = false;
  }

  function setNotice(text, isError = false) {
    message = text;
    messageIsError = isError;
  }

  function syncLookMotion() {
    try {
      lookMotion = loadPreferences()?.global?.motion ?? 'standard';
    } catch {
      lookMotion = 'standard';
    }
  }

  function fillFromProfile(profile) {
    alias = profile?.alias ?? '';
    goals = profile ? [...profile.goals] : [];
    interests = profile ? [...profile.interests] : [];
    boroughs = profile ? [...profile.boroughs] : [];
    neighborhoods = profile ? [...profile.neighborhoods] : [];
    careers = profile ? [...profile.careers] : [];
    syncLookMotion();

    if (profile) {
      accent = profile.accent;
      mode = profile.mode;
    } else {
      const preferences = loadPreferences();
      const primary = String(preferences?.global?.colors?.primary ?? '').toLowerCase();
      accent = ACCENTS.find((item) => item.color.toLowerCase() === primary)?.id ?? 'gold';
      mode = preferences?.global?.mode === 'light'
        ? 'light'
        : (preferences?.global?.mode === 'dark' || document.documentElement?.dataset?.lookResolvedMode !== 'light' ? 'dark' : 'light');
    }
    appearanceTouched = false;
  }

  function loadCurrentMember(memberId) {
    const loaded = loadOnboardingState();
    const id = profileIdFor(memberId);
    const profile = volatileDrafts[id] ?? loaded.state.profiles.find((item) => item.id === id) ?? null;
    savedProfile = profile;
    fillFromProfile(profile);
    aliasError = '';
    clearNotice();
    completionMotion = false;

    if (volatileDrafts[id] || loaded.status === 'invalid' || loaded.status === 'unavailable') {
      saveState = 'unsaved';
    } else if (profile) {
      saveState = 'saved';
    } else {
      saveState = 'ready';
    }

    if (memberId === 'test-admin') {
      activeStage = 'welcome';
      active = false;
      return;
    }

    if (profile?.completed) {
      activeStage = 'welcome';
      active = false;
    } else {
      activeStage = stageForStep(profile?.step ?? 1);
      active = true;
    }
    if (volatileDrafts[id] && activeStage === 'review') {
      setNotice('This setup is still only available for this visit; retry Finish when local storage is available.', true);
    }
  }

  function saveProfileDraft(memberId, step, completed = false) {
    if (memberId === 'test-admin') return false;
    const profile = createPracticeProfile({
      id: profileIdFor(memberId),
      alias: alias.trim(),
      goals,
      interests,
      boroughs,
      neighborhoods,
      careers,
      accent,
      mode,
      step,
      completed
    });
    if (!profile) return false;

    const loaded = loadOnboardingState();
    const volatileProfile = profile.completed ? { ...profile, completed: false } : profile;
    if (loaded.status === 'invalid' || loaded.status === 'unavailable') {
      volatileDrafts[profile.id] = volatileProfile;
      if (profile.id === profileIdFor(currentMemberId)) savedProfile = volatileProfile;
      saveState = 'unsaved';
      return false;
    }

    const profiles = [...loaded.state.profiles];
    const existingIndex = profiles.findIndex((item) => item.id === profile.id);
    if (existingIndex >= 0) profiles[existingIndex] = profile;
    else profiles.push(profile);

    const result = saveOnboardingState({ profiles, lastProfileId: profile.id });
    const confirmed = result.state.profiles.find((item) => item.id === profile.id) ?? null;
    if (!result.ok || !confirmed) {
      volatileDrafts[profile.id] = volatileProfile;
      if (profile.id === profileIdFor(currentMemberId)) savedProfile = volatileProfile;
      saveState = 'unsaved';
      if (result.ok && !confirmed) {
        setNotice('This browser could not confirm the profile in its local setup list. Your choices remain for this visit only; try saving again as you continue.', true);
      }
      return false;
    }

    delete volatileDrafts[profile.id];
    if (profile.id === profileIdFor(currentMemberId)) {
      savedProfile = confirmed;
      saveState = 'saved';
    }
    return true;
  }

  function persistCurrentDraft(step = STEP_FOR_STAGE[activeStage] ?? 1, completed = false) {
    return saveProfileDraft(currentMemberId, step, completed);
  }

  function flushCurrentMember() {
    if (!hasLoadedMember || currentMemberId === 'test-admin') return;
    const id = profileIdFor(currentMemberId);
    const current = volatileDrafts[id] ?? savedProfile;
    if (!active && !current) return;
    const step = current?.completed
      ? 5
      : (active ? (STEP_FOR_STAGE[activeStage] ?? current?.step ?? 1) : (current?.step ?? 1));
    persistCurrentDraft(step, Boolean(current?.completed));
  }

  function handleMemberChange(event) {
    const nextMemberId = typeof event?.detail?.memberId === 'string' ? event.detail.memberId : activeMemberId();
    if (!hasLoadedMember || nextMemberId !== currentMemberId) {
      if (hasLoadedMember && !resetInFlight) flushCurrentMember();
      currentMemberId = nextMemberId;
      hasLoadedMember = true;
      loadCurrentMember(nextMemberId);
      resetArmed = false;
    }
    refreshProfileCatalog();
  }

  function switchLocalProfile() {
    const nextMemberId = pendingProfileId;
    if (!nextMemberId || nextMemberId === currentMemberId) {
      setNotice('Choose a different local profile to switch.');
      return;
    }
    const select = document.getElementById('demo-persona-select');
    if (!select || ![...select.options].some((option) => option.value === nextMemberId)) {
      setNotice('That local profile is no longer available in this browser. Choose another profile.', true);
      refreshProfileCatalog();
      return;
    }
    flushCurrentMember();
    clearNotice();
    resetNotice = '';
    resetNoticeIsError = false;
    resetArmed = false;
    select.value = nextMemberId;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function createLocalPracticeProfile() {
    flushCurrentMember();
    clearNotice();
    resetArmed = false;
    const previousId = currentMemberId;
    window.dispatchEvent(new CustomEvent('mh-orbs:request-new-profile'));
    if (currentMemberId === previousId) {
      setNotice('This browser could not create another local profile. It may have reached the local profile limit.', true);
    }
  }

  async function reopenSavedSetup() {
    loadCurrentMember(currentMemberId);
    if (activeStage === 'welcome') activeStage = stageForStep(savedProfile?.step ?? 1);
    setNotice('Reopened the setup saved for this local profile in this browser.');
    await focusStageHeading();
  }

  async function armReset() {
    resetArmed = true;
    resetNotice = '';
    resetNoticeIsError = false;
    await tick();
    document.getElementById('onboarding-reset-cancel')?.focus({ preventScroll: true });
  }

  async function cancelReset() {
    resetArmed = false;
    resetNotice = '';
    resetNoticeIsError = false;
    await tick();
    document.getElementById('onboarding-reset-data')?.focus({ preventScroll: true });
  }

  function confirmReset() {
    resetArmed = false;
    resetNotice = '';
    resetNoticeIsError = false;
    onboardingResetRequested = true;
    resetInFlight = true;
    try {
      window.dispatchEvent(new CustomEvent('mh-orbs:request-reset'));
    } finally {
      resetInFlight = false;
    }
  }

  function handleLocalDataReset(event) {
    if (!onboardingResetRequested) return;
    onboardingResetRequested = false;
    const detail = event?.detail ?? {};
    const message = typeof detail.message === 'string' ? detail.message : '';
    const ok = detail.ok === true;
    const nextMemberId = activeMemberId();
    currentMemberId = nextMemberId;
    hasLoadedMember = true;
    loadCurrentMember(nextMemberId);
    refreshProfileCatalog();
    resetArmed = false;
    resetNotice = message;
    resetNoticeIsError = !ok;
    recoveryOpen = !ok;
    if (message) setNotice(message, !ok);
    void focusStageHeading();
  }

  function persistCurrentStage() {
    persistCurrentDraft(STEP_FOR_STAGE[activeStage] ?? 1, false);
  }

  function toggleGoal(id) {
    goals = goals.includes(id) ? goals.filter((item) => item !== id) : [...goals, id];
    clearNotice();
    persistCurrentStage();
  }

  function toggleInterest(id, event) {
    if (interests.includes(id)) interests = interests.filter((item) => item !== id);
    else if (interests.length >= 3) {
      if (event?.currentTarget) event.currentTarget.checked = false;
      setNotice('Choose up to 3 learning interests.');
      return;
    } else interests = [...interests, id];
    clearNotice();
    persistCurrentStage();
  }

  function toggleCareer(id, event) {
    if (careers.includes(id)) careers = careers.filter((item) => item !== id);
    else if (careers.length >= 2) {
      if (event?.currentTarget) event.currentTarget.checked = false;
      setNotice('Choose up to 2 career lenses.');
      return;
    } else careers = [...careers, id];
    clearNotice();
    persistCurrentStage();
  }

  function toggleBorough(id) {
    if (boroughs.includes(id)) boroughs = boroughs.filter((item) => item !== id);
    else if (id === 'anywhere') boroughs = ['anywhere'];
    else boroughs = [...boroughs.filter((item) => item !== 'anywhere'), id];

    const nextNeighborhoods = NEIGHBORHOODS.filter((item) => boroughs.includes(item.borough)).map((item) => item.id);
    neighborhoods = neighborhoods.filter((item) => nextNeighborhoods.includes(item));
    clearNotice();
    persistCurrentStage();
  }

  function toggleNeighborhood(id, event) {
    if (neighborhoods.includes(id)) neighborhoods = neighborhoods.filter((item) => item !== id);
    else if (neighborhoods.length >= 4) {
      if (event?.currentTarget) event.currentTarget.checked = false;
      setNotice('Choose up to 4 neighborhoods.');
      return;
    } else neighborhoods = [...neighborhoods, id];
    clearNotice();
    persistCurrentStage();
  }

  function handleAliasInput(event) {
    alias = event.currentTarget.value;
    aliasError = '';
    clearNotice();
    persistCurrentStage();
  }

  function handleAppearanceChange(event) {
    if (event?.currentTarget?.name === 'onboarding-accent') accent = event.currentTarget.value;
    if (event?.currentTarget?.name === 'onboarding-mode') mode = event.currentTarget.value;
    appearanceTouched = true;
    clearNotice();
    persistCurrentStage();
  }

  async function focusStageHeading() {
    await tick();
    document.querySelector('#overview-page [data-onboarding-heading]')?.focus({ preventScroll: true });
  }

  function preventDialogCancel(event) {
    event.preventDefault();
  }

  function preventDialogEscape(event) {
    if (event.key === 'Escape') event.preventDefault();
  }

  $effect(() => {
    const dialog = dialogElement;
    const shouldOpen = isStudentView && active;
    const stage = activeStage;
    const profileId = profileIdFor(currentMemberId);
    if (!dialog) return;
    if (!shouldOpen) {
      if (dialog.open) dialog.close();
      return;
    }
    const opened = !dialog.open;
    if (opened) dialog.showModal();
    if (opened || lastFocusedStage !== stage || lastFocusedProfileId !== profileId) {
      lastFocusedStage = stage;
      lastFocusedProfileId = profileId;
      void focusStageHeading();
    }
  });

  async function focusOverviewHeading() {
    await tick();
    document.querySelector('#overview-page .dashboard-head h1')?.focus({ preventScroll: true });
  }

  async function validateAlias() {
    if (alias.trim()) {
      aliasError = '';
      return true;
    }
    aliasError = 'Enter a nickname or first name only; do not use private information.';
    await tick();
    document.getElementById('onboarding-alias')?.focus({ preventScroll: true });
    return false;
  }

  function applyAppearance() {
    if (!appearanceTouched) return true;
    try {
      const lookResult = savePreferences(lookPreferencesForOnboarding(loadPreferences(), { accent, mode }));
      if (!lookResult.ok) return false;
      const applied = applyPreferences(document.documentElement, lookResult.preferences);
      if (applied) {
        applyResolvedMode(
          document.documentElement,
          applied.mode === 'system' ? resolveSystemMode(document) : applied.mode
        );
      }
      lookMotion = lookResult.preferences.global.motion;
      return Boolean(applied);
    } catch {
      return false;
    }
  }

  async function continueStage() {
    if (activeStage === 'personalization' && !(await validateAlias())) return;
    const index = STAGES.indexOf(activeStage);
    if (index < 0 || index >= STAGES.length - 1) return;

    clearNotice();
    if (activeStage === 'preferences' && !applyAppearance()) {
      setNotice('Look Studio could not confirm this appearance change. It will retry when you finish setup.', true);
    }
    activeStage = STAGES[index + 1];
    active = true;
    persistCurrentDraft(STEP_FOR_STAGE[activeStage], false);
    await focusStageHeading();
  }

  async function goBack() {
    const index = STAGES.indexOf(activeStage);
    if (index <= 0) return;
    clearNotice();
    activeStage = STAGES[index - 1];
    persistCurrentDraft(STEP_FOR_STAGE[activeStage], false);
    await focusStageHeading();
  }

  async function goToStage(stage) {
    if (!STAGES.includes(stage)) return;
    clearNotice();
    aliasError = '';
    activeStage = stage;
    active = true;
    persistCurrentDraft(STEP_FOR_STAGE[stage], false);
    await focusStageHeading();
  }

  async function resumeSetup() {
    const profile = volatileDrafts[profileIdFor(currentMemberId)] ?? savedProfile;
    clearNotice();
    aliasError = '';
    completionMotion = false;
    if (profile?.completed) activeStage = 'personalization';
    else activeStage = stageForStep(profile?.step ?? 1);
    active = true;
    await focusStageHeading();
  }

  async function editSetup() {
    clearNotice();
    aliasError = '';
    completionMotion = false;
    activeStage = 'personalization';
    active = true;
    await focusStageHeading();
  }

  async function finishSetup(event) {
    if (!alias.trim()) {
      aliasError = 'Enter a nickname or first name only; do not use private information.';
      activeStage = 'personalization';
      active = true;
      await tick();
      document.getElementById('onboarding-alias')?.focus({ preventScroll: true });
      return;
    }

    clearNotice();
    if (!applyAppearance()) {
      setNotice('Look Studio could not save the appearance choice. Your setup is still here; retry Finish or edit your choices.', true);
      return;
    }
    const confirmed = persistCurrentDraft(5, true);
    if (!confirmed) {
      setNotice('This setup could not be confirmed as saved in this browser. Your choices are still here; retry Finish or edit your choices.', true);
      return;
    }

    window.dispatchEvent(new CustomEvent('mh-orbs:local-profile-alias', {
      detail: { memberId: currentMemberId, alias: alias.trim().slice(0, 24) }
    }));
    completionMotion = Number(event?.detail) > 0 && !reducedMotion;
    activeStage = 'complete';
    active = true;
    await focusStageHeading();
  }

  async function goToOverview() {
    let loaded = null;
    try {
      loaded = loadOnboardingState();
    } catch {
      loaded = null;
    }
    const profiles = Array.isArray(loaded?.state?.profiles) ? loaded.state.profiles : [];
    const profile = profiles.find((item) => item.id === profileIdFor(currentMemberId)) ?? null;
    if (loaded?.status !== 'loaded' || profile?.completed !== true) {
      if (profile) savedProfile = profile;
      else if (savedProfile) savedProfile = { ...savedProfile, completed: false, step: 5 };
      saveState = 'unsaved';
      activeStage = 'review';
      active = true;
      setNotice('This browser could not verify the saved profile. Your choices remain here; retry Finish when local storage is available.', true);
      await focusStageHeading();
      return;
    }

    dialogElement?.close();
    activeStage = 'welcome';
    completionMotion = false;
    active = false;
    await focusOverviewHeading();
  }

  function selectedLabels(values, options) {
    const labels = options.filter((item) => values.includes(item.id)).map((item) => item.label);
    return labels.length ? labels.join(', ') : 'None selected';
  }

  onMount(() => {
    const select = document.getElementById('demo-persona-select');
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const updateMedia = () => { systemReducedMotion = Boolean(media?.matches); };
    updateMedia();
    media?.addEventListener?.('change', updateMedia);
    if (media && !media.addEventListener) media.addListener?.(updateMedia);

    select?.addEventListener('change', handleMemberChange);
    window.addEventListener('mh-orbs:member-changed', handleMemberChange);
    window.addEventListener('mh-orbs:local-data-reset', handleLocalDataReset);
    handleMemberChange();

    return () => {
      select?.removeEventListener('change', handleMemberChange);
      window.removeEventListener('mh-orbs:member-changed', handleMemberChange);
      window.removeEventListener('mh-orbs:local-data-reset', handleLocalDataReset);
      media?.removeEventListener?.('change', updateMedia);
      if (media && !media.removeEventListener) media.removeListener?.(updateMedia);
    };
  });
</script>

{#if isStudentView && active}
  <dialog
    id="onboarding-dialog"
    bind:this={dialogElement}
    class="onboarding-dialog onboarding-welcome onboarding-flow"
    aria-modal="true"
    aria-labelledby={activeStage === 'complete' ? 'onboarding-complete-title' : 'onboarding-stage-title'}
    onkeydown={preventDialogEscape}
    oncancel={preventDialogCancel}
  >
    {#if activeStage === 'complete'}
      <section
        class="onboarding-stage onboarding-complete"
        class:onboarding-complete--motion={completionMotion}
        data-onboarding-step="complete"
        data-reduced-motion={reducedMotion ? 'true' : 'false'}
        aria-labelledby="onboarding-complete-title"
        aria-live="polite"
      >
        <p class="onboarding-complete-label">Setup saved</p>
        <h2 id="onboarding-complete-title" data-onboarding-heading tabindex="-1">Your practice profile is ready</h2>
        <p>Setup is complete for this fictional local practice profile.</p>
        <p class="onboarding-privacy-copy">Saved in this browser only; nothing is shared or synced.</p>
        <button class="btn btn-primary" id="onboarding-go-to-overview" type="button" onclick={goToOverview}>Go to Overview</button>
      </section>
    {:else}
      <section
        class="onboarding-stage onboarding-form"
        data-onboarding-step={activeStage}
        data-reduced-motion={reducedMotion ? 'true' : 'false'}
        aria-labelledby="onboarding-stage-title"
      >
        <div class="onboarding-progress">
          <div class="onboarding-progress-copy">
            <span>Student setup</span>
            <strong>Step {currentStepNumber} of 5</strong>
          </div>
          <div
            class="onboarding-progress-track"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin="1"
            aria-valuemax="5"
            aria-valuenow={currentStepNumber}
            aria-valuetext={`Step ${currentStepNumber} of 5`}
          ><span style={`width: ${currentStepNumber * 20}%`}></span></div>
        </div>

        <p
          class="onboarding-save-status"
          data-onboarding-save-state={saveState}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {#if saveState === 'unsaved'}
            Not saved. This draft is only available for this visit and may be lost if you leave or reload.
          {:else if saveState === 'saved'}
            Saved in this browser only; not synced across devices.
          {:else}
            Not saved yet. Your choices will save in this browser as you move through setup.
          {/if}
        </p>

        {#if activeStage === 'welcome'}
          <div class="onboarding-stage-copy">
            <h2 id="onboarding-stage-title" data-onboarding-heading tabindex="-1">Welcome to MH Orbs</h2>
            <p class="onboarding-intro">Set up a fictional practice profile and make this local learning simulation feel more like your own.</p>
            <p class="onboarding-privacy-copy">Saved in this browser only; nothing is shared or synced. This is not a secure financial account. Do not enter private or financial details.</p>
            <p>Use a first name or nickname only. Choose NYC interests, not an address, and career lenses without salary promises.</p>
          </div>
        {:else if activeStage === 'personalization'}
          <div class="onboarding-stage-copy">
            <h2 id="onboarding-stage-title" data-onboarding-heading tabindex="-1">Make your practice profile yours</h2>
            <p class="onboarding-intro">Use a first name or nickname only to label this local practice profile.</p>
            <div class="field onboarding-alias-field">
              <label for="onboarding-alias">Nickname (no private information)</label>
              <input
                class="control"
                id="onboarding-alias"
                name="nickname"
                type="text"
                maxlength="24"
                autocomplete="off"
                required
                value={alias}
                aria-invalid={aliasError ? 'true' : undefined}
                aria-describedby={aliasError ? 'onboarding-alias-error onboarding-alias-help' : 'onboarding-alias-help'}
                oninput={handleAliasInput}
              >
              <span class="muted small" id="onboarding-alias-help">A nickname or pseudonym is enough. Do not use legal, contact, or financial information.</span>
              {#if aliasError}<span class="onboarding-error" id="onboarding-alias-error">{aliasError}</span>{/if}
            </div>

            <fieldset class="onboarding-fieldset">
              <legend>NYC boroughs of interest</legend>
              <p class="onboarding-fieldset-help">These are places you may want to explore, not a home address.</p>
              <div class="onboarding-choice-grid">
                {#each BOROUGHS as borough (borough.id)}
                  <label class="onboarding-option"><input type="checkbox" checked={boroughs.includes(borough.id)} onchange={() => toggleBorough(borough.id)}><span>{borough.label}</span></label>
                {/each}
              </div>
            </fieldset>

            {#if !boroughs.includes('anywhere') && availableNeighborhoods.length}
              <fieldset class="onboarding-fieldset">
                <legend>NYC neighborhoods of interest (up to 4)</legend>
                <div class="onboarding-choice-grid">
                  {#each availableNeighborhoods as item (item.id)}
                    <label class="onboarding-option"><input type="checkbox" checked={neighborhoods.includes(item.id)} onchange={(event) => toggleNeighborhood(item.id, event)}><span>{item.label}</span></label>
                  {/each}
                </div>
              </fieldset>
            {/if}

            <fieldset class="onboarding-fieldset">
              <legend>Career lens (up to 2)</legend>
              <p class="onboarding-fieldset-help">Explore possibilities; this is not a promise about salary or outcomes.</p>
              <div class="onboarding-choice-grid">
                {#each CAREERS as career (career.id)}
                  <label class="onboarding-option"><input type="checkbox" checked={careers.includes(career.id)} onchange={(event) => toggleCareer(career.id, event)}><span>{career.label}</span></label>
                {/each}
              </div>
            </fieldset>
          </div>
        {:else if activeStage === 'goals'}
          <div class="onboarding-stage-copy">
            <h2 id="onboarding-stage-title" data-onboarding-heading tabindex="-1">Choose what you want to practice</h2>
            <p class="onboarding-intro">Pick any goals and learning interests that feel useful. Both sections are optional.</p>
            <fieldset class="onboarding-fieldset">
              <legend>Club goals</legend>
              <div class="onboarding-choice-grid">
                {#each GOALS as goal (goal.id)}
                  <label class="onboarding-option"><input type="checkbox" checked={goals.includes(goal.id)} onchange={() => toggleGoal(goal.id)}><span>{goal.label}</span></label>
                {/each}
              </div>
            </fieldset>
            <fieldset class="onboarding-fieldset">
              <legend>Learning interests (optional, up to 3)</legend>
              <div class="onboarding-choice-grid">
                {#each LEARNING_INTERESTS as interest (interest.id)}
                  <label class="onboarding-option"><input type="checkbox" checked={interests.includes(interest.id)} onchange={(event) => toggleInterest(interest.id, event)}><span>{interest.label}</span></label>
                {/each}
              </div>
            </fieldset>
          </div>
        {:else if activeStage === 'preferences'}
          <div class="onboarding-stage-copy">
            <h2 id="onboarding-stage-title" data-onboarding-heading tabindex="-1">Choose an appearance</h2>
            <p class="onboarding-intro">Preview an accent and theme. They use the existing Look Studio settings; your other Look Studio choices stay unchanged.</p>
            <fieldset class="onboarding-fieldset">
              <legend>Appearance</legend>
              <div class="onboarding-choice-grid">
                {#each ACCENTS as option (option.id)}
                  <label class="onboarding-option">
                    <input type="radio" name="onboarding-accent" value={option.id} checked={accent === option.id} onchange={handleAppearanceChange}>
                    <span class="onboarding-swatch" style={`--swatch-color: ${option.color}`} aria-hidden="true"></span>
                    <span>{option.label}</span>
                  </label>
                {/each}
                <label class="onboarding-option"><input type="radio" name="onboarding-mode" value="dark" checked={mode === 'dark'} onchange={handleAppearanceChange}><span>Dark</span></label>
                <label class="onboarding-option"><input type="radio" name="onboarding-mode" value="light" checked={mode === 'light'} onchange={handleAppearanceChange}><span>Light</span></label>
              </div>
            </fieldset>
            <div id="onboarding-look-preview" class="onboarding-look-preview" style={`--preview-accent: ${activeAccent.color}`}>
              <strong>Preview · {activeAccent.label}</strong>
              <span>{mode === 'light' ? 'Light' : 'Dark'} theme, using your current Look Studio settings</span>
            </div>
          </div>
        {:else if activeStage === 'review'}
          <div class="onboarding-stage-copy">
            <h2 id="onboarding-stage-title" data-onboarding-heading tabindex="-1">Review your setup</h2>
            <p class="onboarding-intro">Check the choices attached to this local practice profile. You can return to any group to make changes.</p>
            <div class="onboarding-review-grid">
              <section class="onboarding-review-group" aria-labelledby="onboarding-review-profile-title">
                <div><h3 id="onboarding-review-profile-title">Profile and NYC interests</h3><p>{alias.trim() || 'No nickname yet'}</p><p>{selectedLabels(boroughs, BOROUGHS)}</p><p>{selectedLabels(neighborhoods, NEIGHBORHOODS)}</p><p>{selectedLabels(careers, CAREERS)}</p></div>
                <button class="btn btn-secondary" id="onboarding-edit-personalization" type="button" onclick={() => goToStage('personalization')}>Edit personalization</button>
              </section>
              <section class="onboarding-review-group" aria-labelledby="onboarding-review-goals-title">
                <div><h3 id="onboarding-review-goals-title">Goals and learning interests</h3><p>{selectedLabels(goals, GOALS)}</p><p>{selectedLabels(interests, LEARNING_INTERESTS)}</p></div>
                <button class="btn btn-secondary" id="onboarding-edit-goals" type="button" onclick={() => goToStage('goals')}>Edit goals and interests</button>
              </section>
              <section class="onboarding-review-group" aria-labelledby="onboarding-review-appearance-title">
                <div><h3 id="onboarding-review-appearance-title">Appearance</h3><p>{activeAccent.label}, {mode === 'light' ? 'Light' : 'Dark'} theme</p></div>
                <button class="btn btn-secondary" id="onboarding-edit-preferences" type="button" onclick={() => goToStage('preferences')}>Edit appearance</button>
              </section>
            </div>
          </div>
        {/if}

        {#if message}
          <p class="onboarding-message" class:error={messageIsError} role="status" aria-live="polite">{message}</p>
        {/if}

        <div class="onboarding-actions">
          {#if activeStage !== 'welcome'}
            <button class="btn btn-secondary" id="onboarding-back" type="button" onclick={goBack}>Back</button>
          {/if}
          {#if activeStage === 'review'}
            <button class="btn btn-primary" id="onboarding-finish" type="button" onclick={finishSetup}>Finish setup</button>
          {:else}
            <button class="btn btn-primary" id="onboarding-continue" type="button" onclick={continueStage}>{activeStage === 'welcome' ? 'Get started' : 'Continue'}</button>
          {/if}
        </div>

        <details
          class="onboarding-recovery"
          bind:open={recoveryOpen}
          ontoggle={(event) => { if (event.currentTarget.open) refreshProfileCatalog(); }}
        >
          <summary>Profile and data options</summary>
          <div class="onboarding-recovery-body">
            <p class="onboarding-recovery-help">
              These controls stay in this browser. Switching or reopening a profile does not sign you in or grant real permissions.
            </p>
            <div class="field onboarding-profile-switch">
              <label for="onboarding-profile-select">Switch or reopen a local profile</label>
              <select
                class="control"
                id="onboarding-profile-select"
                value={pendingProfileId}
                onchange={(event) => { pendingProfileId = event.currentTarget.value; clearNotice(); }}
              >
                {#if fixtureProfiles.length}
                  <optgroup label="Practice fixtures">
                    {#each fixtureProfiles as item (item.id)}
                      <option value={item.id}>{item.label}</option>
                    {/each}
                  </optgroup>
                {/if}
                {#if localProfiles.length}
                  <optgroup label="Your local profiles">
                    {#each localProfiles as item (item.id)}
                      <option value={item.id}>{item.label}</option>
                    {/each}
                  </optgroup>
                {/if}
              </select>
              <span class="muted small" id="onboarding-profile-help">
                Each profile keeps its own setup and simulation data. Practice fixtures are shared samples; your local profiles belong to this browser.
              </span>
            </div>
            <div class="onboarding-recovery-actions">
              <button
                class="btn btn-secondary"
                id="onboarding-switch-profile"
                type="button"
                onclick={switchLocalProfile}
                disabled={pendingProfileId === currentMemberId}
              >Switch profile</button>
              <button class="btn btn-secondary" id="onboarding-new-profile" type="button" onclick={createLocalPracticeProfile}>New practice profile</button>
              {#if savedProfile && !savedProfile.completed}
                <button class="btn btn-secondary" id="onboarding-reopen-setup" type="button" onclick={reopenSavedSetup}>Reopen saved setup</button>
              {/if}
              {#if !resetArmed}
                <button class="btn btn-secondary" id="onboarding-reset-data" type="button" onclick={armReset}>Reset this browser’s data…</button>
              {/if}
            </div>
            {#if resetArmed}
              <div class="onboarding-reset-warning" role="alert">
                <strong>Reset local data?</strong>
                <p>
                  This clears this browser’s simulation balances and activity, local profiles and their setup, and roster entries. It keeps Look Studio appearance settings and saved scenario plans. Nothing was ever shared with the club.
                </p>
                <div class="onboarding-recovery-actions">
                  <button class="btn btn-secondary" id="onboarding-reset-cancel" type="button" onclick={cancelReset}>Cancel</button>
                  <button class="btn btn-primary" id="onboarding-reset-confirm" type="button" onclick={confirmReset}>Reset this browser’s data</button>
                </div>
              </div>
            {/if}
            {#if resetNotice}
              <p class="onboarding-recovery-notice" class:error={resetNoticeIsError} role="status" aria-live="polite">{resetNotice}</p>
            {/if}
          </div>
        </details>
      </section>
    {/if}
  </dialog>
{:else if isStudentView}
  <section id="onboarding-status-card" class="status-box onboarding-status" aria-label="Student profile setup">
    <div class="onboarding-status-copy">
      {#if savedProfile?.completed}
        <strong>Setup complete{savedProfile.alias ? ` as ${savedProfile.alias}` : ''}.</strong>
        <span>Your local practice profile is ready. These choices are saved in this browser only.</span>
      {:else if savedProfile}
        <strong>Setup in progress{savedProfile.alias ? ` as ${savedProfile.alias}` : ''}.</strong>
        <span>{saveState === 'unsaved' ? 'Not saved. This draft may be lost if you leave or reload.' : 'Your choices are saved in this browser only; finish anytime.'}</span>
      {:else}
        <strong>Set up your student profile.</strong>
        <span>Personalize a fictional local practice profile whenever you are ready.</span>
      {/if}
    </div>
    {#if savedProfile?.completed}
      <button class="btn btn-secondary" id="onboarding-edit" type="button" onclick={editSetup}>Edit setup</button>
    {:else if savedProfile}
      <button class="btn btn-secondary" id="onboarding-resume" type="button" onclick={resumeSetup}>Resume setup</button>
    {:else}
      <button class="btn btn-secondary" id="onboarding-start" type="button" onclick={resumeSetup}>Start setup</button>
    {/if}
  </section>
{/if}

<style>
  .onboarding-dialog.onboarding-welcome {
    box-sizing: border-box;
    width: min(900px, calc(100vw - 24px - var(--safe-area-left, 0px) - var(--safe-area-right, 0px)));
    max-width: none;
    max-height: calc(100vh - 24px - var(--safe-area-top, 0px) - var(--safe-area-bottom, 0px));
    max-height: calc(100dvh - 24px - var(--safe-area-top, 0px) - var(--safe-area-bottom, 0px));
    margin: auto;
    padding: 0;
    border: 0;
    border-radius: var(--look-radius, var(--radius-panel, 16px));
    background: transparent;
    color: var(--color-text);
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .onboarding-dialog[open] { display: grid; }

  .onboarding-dialog::backdrop {
    background: rgba(5, 10, 18, 0.64);
    backdrop-filter: blur(2px) saturate(160%);
    -webkit-backdrop-filter: blur(2px) saturate(160%);
  }

  .onboarding-welcome {
    width: 100%;
    max-width: 900px;
    min-width: 0;
    margin: 0;
  }

  .onboarding-flow {
    display: grid;
    gap: var(--space-4, 16px);
  }

  .onboarding-form,
  .onboarding-complete {
    display: grid;
    gap: var(--space-5, 20px);
    width: 100%;
    max-width: 100%;
    min-width: 0;
    padding: clamp(18px, 3vw, 28px);
    border: var(--look-border-width, 1px) var(--look-style-border-style, solid) var(--look-style-border-color, var(--color-border-strong));
    border-radius: var(--look-radius, var(--radius-panel, 16px));
    background-color: var(--color-surface-raised);
    background-image: linear-gradient(145deg, color-mix(in srgb, var(--look-color-primary, var(--color-accent)) 6%, transparent), transparent 44%), linear-gradient(180deg, rgba(255, 255, 255, 0.035), transparent 30%);
    box-shadow: var(--look-shadow, var(--shadow-panel)), var(--look-style-extra-shadow, inset 0 1px 1px rgba(255, 255, 255, 0.7), inset 0 -1px 2px rgba(0, 0, 0, 0.22), inset 0 0 24px rgba(255, 255, 255, 0.035));
    backdrop-filter: blur(min(var(--look-glass-blur, var(--glass-blur)), 4px)) saturate(170%);
    -webkit-backdrop-filter: blur(min(var(--look-glass-blur, var(--glass-blur)), 4px)) saturate(170%);
    color: var(--color-text);
  }

  .onboarding-stage:not(.onboarding-complete) {
    animation: onboarding-enter var(--duration-standard, 180ms) var(--ease-standard, ease-out) both;
  }

  .onboarding-complete--motion {
    animation: onboarding-enter var(--duration-standard, 180ms) var(--ease-standard, ease-out) both;
  }

  @keyframes onboarding-enter {
    from { opacity: 0.55; transform: translateY(8px); }
    to { opacity: 1; transform: none; }
  }

  .onboarding-stage[data-reduced-motion="true"] {
    animation: none !important;
    transition: none !important;
    transform: none !important;
    opacity: 1 !important;
  }

  .onboarding-progress {
    display: grid;
    gap: var(--space-2, 8px);
  }

  .onboarding-progress-copy {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2, 8px);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm, 0.875rem);
  }

  .onboarding-progress-copy strong { color: var(--color-text); }

  .onboarding-progress-track {
    height: 7px;
    overflow: hidden;
    border-radius: var(--radius-pill, 999px);
    background: var(--color-surface-muted);
    box-shadow: inset 0 0 0 1px var(--color-border);
  }

  .onboarding-progress-track span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--look-color-primary, var(--color-accent));
  }

  .onboarding-save-status {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-control, 10px);
    background: var(--color-surface-quiet);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm, 0.875rem);
  }

  .onboarding-save-status[data-onboarding-save-state="unsaved"] {
    background: var(--color-warning-soft);
    color: var(--color-warning);
  }

  .onboarding-stage-copy {
    display: grid;
    gap: var(--space-4, 16px);
    min-width: 0;
  }

  .onboarding-stage-copy h2,
  .onboarding-complete h2 {
    max-width: 22ch;
    margin: var(--space-3, 12px) 0 0;
    color: var(--color-text);
    font-size: clamp(1.4rem, 3vw, var(--font-size-display, 2.25rem));
    line-height: var(--line-height-tight, 1.18);
    letter-spacing: -0.025em;
    text-wrap: balance;
  }

  .onboarding-stage-copy h2[tabindex="-1"]:focus,
  .onboarding-complete h2[tabindex="-1"]:focus {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 4px;
    border-radius: 4px;
  }

  .onboarding-stage-copy p,
  .onboarding-complete p {
    max-width: 72ch;
    margin: 0;
    line-height: var(--line-height-body, 1.55);
    overflow-wrap: anywhere;
  }

  .onboarding-intro {
    color: var(--color-text-muted);
    font-size: var(--font-size-md, 1.125rem);
  }

  .onboarding-privacy-copy {
    color: var(--color-text);
    font-weight: 600;
  }

  .onboarding-fieldset {
    display: grid;
    gap: var(--space-3, 12px);
    min-width: 0;
    margin: 0;
    padding: var(--space-4, 16px);
    border: 1px solid var(--look-style-border-color, var(--color-border-strong));
    border-radius: var(--look-radius, var(--radius-control, 10px));
    background: var(--color-surface-quiet);
  }

  .onboarding-fieldset legend {
    max-width: 100%;
    padding: 0 var(--space-1, 4px);
    color: var(--color-text);
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .onboarding-fieldset-help {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm, 0.875rem);
  }

  .onboarding-choice-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
    gap: var(--space-2, 8px);
    min-width: 0;
  }

  .onboarding-option {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3, 12px);
    min-width: 0;
    min-height: 44px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control, 10px);
    background: var(--color-surface-glass);
    color: var(--color-text);
    line-height: 1.4;
    overflow-wrap: anywhere;
    cursor: pointer;
    transition: border-color var(--duration-quick, 120ms) var(--ease-standard), background-color var(--duration-quick, 120ms) var(--ease-standard);
  }

  .onboarding-option:hover {
    border-color: var(--color-border-strong);
    background: var(--color-surface-raised);
  }

  .onboarding-option:has(input:checked) {
    border-color: var(--color-accent-line);
    background: var(--color-accent-soft);
  }

  .onboarding-option:has(input:focus-visible) {
    outline: 2px solid var(--color-focus-ring);
    outline-offset: 2px;
  }

  .onboarding-option input {
    flex: 0 0 18px;
    width: 18px;
    height: 18px;
    margin: 2px 0 0;
    accent-color: var(--look-color-primary, var(--color-accent));
  }

  .onboarding-option span:last-child { min-width: 0; }

  .onboarding-swatch {
    flex: 0 0 16px;
    width: 16px;
    height: 16px;
    margin-top: 1px;
    border: 1px solid var(--color-border-strong);
    border-radius: 50%;
    background: var(--swatch-color);
  }

  .onboarding-alias-field { min-width: 0; }
  .onboarding-alias-field .control { width: 100%; min-width: 0; min-height: 44px; }
  .onboarding-alias-field .muted { line-height: 1.45; }
  .onboarding-error { color: var(--color-negative); font-size: var(--font-size-sm, 0.875rem); }

  .onboarding-look-preview {
    display: grid;
    gap: var(--space-2, 8px);
    min-width: 0;
    padding: var(--space-4, 16px);
    border: 1px solid var(--preview-accent);
    border-radius: var(--look-radius, var(--radius-card, 14px));
    background: color-mix(in srgb, var(--preview-accent) 18%, var(--color-surface-raised));
    color: var(--color-text);
    overflow-wrap: anywhere;
  }

  .onboarding-look-preview strong { color: var(--color-text); }
  .onboarding-look-preview span { color: var(--color-text-muted); }

  .onboarding-review-grid { display: grid; gap: var(--space-3, 12px); min-width: 0; }

  .onboarding-review-group {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3, 12px);
    min-width: 0;
    padding: var(--space-4, 16px);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card, 14px);
    background: var(--color-surface-quiet);
  }

  .onboarding-review-group > div { flex: 1 1 18rem; min-width: 0; }
  .onboarding-review-group h3 { margin: 0 0 var(--space-2, 8px); font-size: var(--font-size-md, 1.125rem); }
  .onboarding-review-group p + p { margin-top: var(--space-2, 8px); }

  .onboarding-message {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-control, 10px);
    background: var(--color-warning-soft);
    color: var(--color-warning);
    overflow-wrap: anywhere;
  }

  .onboarding-message.error { background: var(--color-negative-soft); color: var(--color-negative); }

  .onboarding-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-top: var(--space-2, 8px);
  }

  .onboarding-actions .btn,
  .onboarding-complete .btn,
  .onboarding-status .btn { min-height: 44px; }

  .onboarding-recovery {
    min-width: 0;
    padding-top: var(--space-3, 12px);
    border-top: 1px solid var(--color-border);
  }

  .onboarding-recovery summary {
    display: flex;
    align-items: center;
    min-height: 44px;
    color: var(--color-text-muted);
    font-weight: 600;
    cursor: pointer;
  }

  .onboarding-recovery summary:focus-visible {
    outline: 2px solid var(--look-color-primary, var(--color-accent));
    outline-offset: 2px;
    border-radius: var(--radius-control, 10px);
  }

  .onboarding-recovery-body {
    display: grid;
    gap: var(--space-3, 12px);
    min-width: 0;
    padding-top: var(--space-3, 12px);
  }

  .onboarding-recovery-help {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm, 0.875rem);
    line-height: var(--line-height-body, 1.55);
    overflow-wrap: anywhere;
  }

  .onboarding-profile-switch {
    display: grid;
    gap: var(--space-2, 8px);
    min-width: 0;
  }

  .onboarding-profile-switch .control {
    width: 100%;
    min-width: 0;
    min-height: 44px;
  }

  .onboarding-profile-switch .muted { line-height: 1.45; }

  .onboarding-recovery-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2, 8px);
  }

  .onboarding-recovery-actions .btn { min-height: 44px; }

  .onboarding-reset-warning {
    display: grid;
    gap: var(--space-3, 12px);
    min-width: 0;
    padding: var(--space-4, 16px);
    border: 1px solid var(--color-negative);
    border-radius: var(--radius-control, 10px);
    background: var(--color-negative-soft);
    overflow-wrap: anywhere;
  }

  .onboarding-reset-warning p { margin: 0; }

  .onboarding-recovery-notice {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm, 0.875rem);
    line-height: var(--line-height-body, 1.55);
    overflow-wrap: anywhere;
  }

  .onboarding-recovery-notice.error { color: var(--color-negative); }

  .onboarding-complete { align-content: start; }
  .onboarding-complete-label { color: var(--color-positive); font-weight: 700; }
  .onboarding-complete .btn { justify-self: start; }

  .onboarding-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3, 12px);
    width: 100%;
    max-width: 900px;
    margin: 0 auto var(--space-5, 20px);
  }

  .onboarding-status-copy { display: grid; flex: 1 1 20rem; gap: var(--space-1, 4px); min-width: 0; }
  .onboarding-status-copy span { color: var(--color-text-muted); overflow-wrap: anywhere; }

  @media (prefers-reduced-motion: reduce) {
    .onboarding-stage {
      animation: none !important;
      transition: none !important;
      transform: none !important;
      opacity: 1 !important;
    }
  }

  @media (min-width: 361px) and (max-width: 760px) {
    .onboarding-choice-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 420px) {
    .onboarding-form,
    .onboarding-complete { padding: 16px; }
    .onboarding-fieldset { padding: 12px; }
    .onboarding-review-group { padding: 12px; }
    .onboarding-actions .btn { flex: 1 1 auto; }
  }
</style>
