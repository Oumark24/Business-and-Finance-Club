<script>
  import { onMount } from 'svelte';
  import {
    ACCENTS, BOROUGHS, CAREERS, GOALS, LEARNING_INTERESTS, NEIGHBORHOODS,
    activeMemberIdFromDemo, createPracticeProfile, loadOnboardingState,
    lookPreferencesForOnboarding, saveOnboardingState
  } from '../features/onboarding/store.js';
  import { applyPreferences } from '../features/look-studio/apply.js';
  import { loadPreferences, savePreferences } from '../features/look-studio/store.js';

  let expanded = $state(false);
  let dismissed = $state(false);
  let savedAlias = $state('');
  let savedPartial = $state(false);
  let savedPartialAlias = $state('');
  let currentMemberId = $state('test-student');
  let alias = $state('');
  let goals = $state([]);
  let interests = $state([]);
  let boroughs = $state([]);
  let neighborhoods = $state([]);
  let careers = $state([]);
  let accent = $state('gold');
  let mode = $state('dark');
  let message = $state('');
  let messageIsError = $state(false);

  // Locally created simulation profiles already carry the practice- prefix; their
  // onboarding record must reuse the same canonical profile ID.
  const profileIdFor = (memberId) => (String(memberId).startsWith('practice-') ? memberId : 'practice-' + memberId);
  const availableNeighborhoods = $derived(NEIGHBORHOODS.filter((item) => boroughs.includes(item.borough)));
  // Rendered without an onMount gate so the fresh-setup form is present in
  // server-rendered markup; refresh() settles the saved/resumed state after mount.
  const isStudentView = $derived(currentMemberId !== 'test-admin');

  function fillFromProfile(profile) {
    alias = profile?.alias ?? '';
    goals = profile ? [...profile.goals] : [];
    interests = profile ? [...profile.interests] : [];
    boroughs = profile ? [...profile.boroughs] : [];
    neighborhoods = profile ? [...profile.neighborhoods] : [];
    careers = profile ? [...profile.careers] : [];
    accent = profile?.accent ?? 'gold';
    mode = profile?.mode ?? 'dark';
  }

  // The saved simulation state is the canonical active profile: the persona
  // select can lag behind a programmatic switch (no change event fires when
  // app.js assigns select.value), and saving under a stale id would write one
  // profile's setup into another's record.
  function activeMemberId() {
    return activeMemberIdFromDemo() ?? document.getElementById('demo-persona-select')?.value ?? 'test-student';
  }

  function refresh() {
    currentMemberId = activeMemberId();
    const { state } = loadOnboardingState();
    const existing = state.profiles.find((item) => item.id === profileIdFor(currentMemberId));
    savedAlias = existing?.completed ? existing.alias : '';
    savedPartial = Boolean(existing && !existing.completed
      && (existing.alias || existing.goals.length || existing.interests.length || existing.boroughs.length || existing.careers.length));
    savedPartialAlias = savedPartial ? existing.alias : '';
    expanded = false;
    dismissed = false;
    message = '';
    if (!expanded) fillFromProfile(existing);
  }

  function setHint(text) {
    message = text;
    messageIsError = true;
  }

  // Appearance flows through the same Look Studio preferences as manual
  // edits: saved device-wide in this browser and applied to the document.
  function applyAppearance() {
    try {
      const lookResult = savePreferences(lookPreferencesForOnboarding(loadPreferences(), { accent, mode }));
      if (lookResult.ok) applyPreferences(document.documentElement, lookResult.preferences);
    } catch { /* Keep the current look when the browser blocks the change. */ }
  }

  function toggleGoal(value) {
    if (goals.includes(value)) { goals = goals.filter((item) => item !== value); return; }
    goals = [...goals, value];
  }

  function toggleInterest(value) {
    if (interests.includes(value)) { interests = interests.filter((item) => item !== value); return; }
    if (interests.length >= 3) { setHint('Choose up to 3 learning interests.'); return; }
    interests = [...interests, value];
  }

  function toggleCareer(value) {
    if (careers.includes(value)) { careers = careers.filter((item) => item !== value); return; }
    if (careers.length >= 2) { setHint('Choose up to 2 career lenses.'); return; }
    careers = [...careers, value];
  }

  function toggleNeighborhood(id) {
    if (neighborhoods.includes(id)) { neighborhoods = neighborhoods.filter((item) => item !== id); return; }
    if (neighborhoods.length >= 4) { setHint('Choose up to 4 neighborhoods.'); return; }
    neighborhoods = [...neighborhoods, id];
  }

  function toggleBorough(value) {
    if (boroughs.includes(value)) {
      boroughs = boroughs.filter((item) => item !== value);
    } else if (value === 'anywhere') {
      boroughs = ['anywhere'];
    } else {
      boroughs = [...boroughs.filter((item) => item !== 'anywhere'), value];
    }
    neighborhoods = neighborhoods.filter((id) => availableNeighborhoods.some((item) => item.id === id));
  }

  function saveProgress() {
    const trimmed = alias.trim();
    if (!trimmed && !goals.length && !interests.length && !boroughs.length && !careers.length) {
      setHint('Pick a nickname or at least one interest to save progress.');
      return;
    }
    const memberId = activeMemberId();
    const { state } = loadOnboardingState();
    const profiles = state.profiles.filter((item) => item.id !== profileIdFor(memberId));
    const profile = createPracticeProfile({
      id: profileIdFor(memberId),
      alias: trimmed,
      goals, interests, boroughs, neighborhoods, careers, accent, mode,
      step: 4,
      completed: false
    });
    profiles.push(profile);
    const result = saveOnboardingState({ profiles, lastProfileId: profile.id });
    if (!result.ok) { setHint('This browser blocked saving, so the setup applies to this visit only.'); return; }
    applyAppearance();
    savedPartial = true;
    savedPartialAlias = profile.alias;
    expanded = false;
    message = '';
  }

  function saveProfile() {
    const trimmed = alias.trim();
    if (!trimmed) { setHint('Enter a nickname or first name only; do not use private information.'); return; }
    const memberId = activeMemberId();
    const { state } = loadOnboardingState();
    const profiles = state.profiles.filter((item) => item.id !== profileIdFor(memberId));
    const profile = createPracticeProfile({
      id: profileIdFor(memberId),
      alias: trimmed,
      goals, interests, boroughs, neighborhoods, careers, accent, mode,
      step: 5,
      completed: true
    });
    profiles.push(profile);
    const result = saveOnboardingState({ profiles, lastProfileId: profile.id });
    if (!result.ok) { setHint('This browser blocked saving, so the setup applies to this visit only.'); return; }
    applyAppearance();
    savedAlias = profile.alias;
    savedPartial = false;
    savedPartialAlias = '';
    expanded = false;
    message = 'Profile saved in this browser only. Nothing is shared with the club.';
    messageIsError = false;
    window.dispatchEvent(new CustomEvent('mh-orbs:local-profile-alias', {
      detail: { memberId, alias: profile.alias }
    }));
  }

  onMount(() => {
    refresh();
    const select = document.getElementById('demo-persona-select');
    select?.addEventListener('change', refresh);
    window.addEventListener('mh-orbs:member-changed', refresh);
    return () => {
      select?.removeEventListener('change', refresh);
      window.removeEventListener('mh-orbs:member-changed', refresh);
    };
  });
</script>

{#if isStudentView && (dismissed || savedAlias || savedPartial) && !expanded}
  <section class="status-box onboarding-welcome" aria-label="Student profile setup">
    <div class="onboarding-summary-row">
      <p>
        {#if savedAlias}
          <strong>Practicing as {savedAlias}.</strong> Your nickname, goals, NYC interests, career lens, and colors are saved in this browser only.
        {:else if savedPartial}
          <strong>Setup in progress{savedPartialAlias ? ` as ${savedPartialAlias}` : ''}.</strong> Your choices so far are saved in this browser only; finish anytime.
        {:else}
          <strong>Set up your student profile</strong> to pick a nickname, goals, NYC interests, a career lens, and colors.
        {/if}
      </p>
      <button class="btn btn-secondary" type="button" onclick={() => { dismissed = false; expanded = true; }}>
        {savedAlias ? 'Edit setup' : savedPartial ? 'Resume setup' : 'Start setup'}
      </button>
    </div>
  </section>
{:else if isStudentView}
  <section class="status-box onboarding-welcome" aria-labelledby="onboarding-title">
    <h2 id="onboarding-title">Set up your student profile</h2>
    <p class="onboarding-intro">Pick a nickname, what you want to learn, your NYC interests, a career lens, and an accent color. Everything stays in this browser until shared club storage exists. Use a first name or nickname only.</p>
    <form class="onboarding-form" onsubmit={(event) => { event.preventDefault(); saveProfile(); }}>
      <div class="field">
        <label for="onboarding-alias">Nickname (no private information)</label>
        <input class="control" id="onboarding-alias" maxlength="24" autocomplete="off" bind:value={alias} required>
      </div>
      <fieldset class="onboarding-set">
        <legend>Club goals</legend>
        {#each GOALS as goal (goal.id)}
          <label class="onboarding-option"><input type="checkbox" checked={goals.includes(goal.id)} onchange={() => toggleGoal(goal.id)}> {goal.label}</label>
        {/each}
      </fieldset>
      <fieldset class="onboarding-set">
        <legend>Learning interests (optional, up to 3)</legend>
        {#each LEARNING_INTERESTS as interest (interest.id)}
          <label class="onboarding-option"><input type="checkbox" checked={interests.includes(interest.id)} onchange={() => toggleInterest(interest.id)}> {interest.label}</label>
        {/each}
      </fieldset>
      <fieldset class="onboarding-set">
        <legend>NYC boroughs of interest</legend>
        {#each BOROUGHS as borough (borough.id)}
          <label class="onboarding-option"><input type="checkbox" checked={boroughs.includes(borough.id)} onchange={() => toggleBorough(borough.id)}> {borough.label}</label>
        {/each}
      </fieldset>
      {#if !boroughs.includes('anywhere') && availableNeighborhoods.length}
        <fieldset class="onboarding-set">
          <legend>Neighborhoods (up to 4)</legend>
          {#each availableNeighborhoods as item (item.id)}
            <label class="onboarding-option"><input type="checkbox" checked={neighborhoods.includes(item.id)} onchange={() => toggleNeighborhood(item.id)}> {item.label}</label>
          {/each}
        </fieldset>
      {/if}
      <fieldset class="onboarding-set">
        <legend>Career lens (up to 2)</legend>
        {#each CAREERS as career (career.id)}
          <label class="onboarding-option"><input type="checkbox" checked={careers.includes(career.id)} onchange={() => toggleCareer(career.id)}> {career.label}</label>
        {/each}
      </fieldset>
      <fieldset class="onboarding-set">
        <legend>Appearance</legend>
        <div class="onboarding-appearance">
          {#each ACCENTS as option (option.id)}
            <label class="onboarding-option"><input type="radio" name="onboarding-accent" value={option.id} bind:group={accent}><span class="swatch-dot" style="background: {option.color}" aria-hidden="true"></span> {option.label}</label>
          {/each}
          <label class="onboarding-option"><input type="radio" name="onboarding-mode" value="dark" bind:group={mode}> Dark</label>
          <label class="onboarding-option"><input type="radio" name="onboarding-mode" value="light" bind:group={mode}> Light</label>
        </div>
      </fieldset>
      <div class="form-row">
        <button class="btn btn-primary" type="submit">Save profile</button>
        {#if !savedAlias}
          <button class="btn btn-secondary" id="onboarding-save-progress" type="button" onclick={saveProgress}>Save progress</button>
        {/if}
        {#if savedAlias || savedPartial}
          <button class="btn btn-secondary" type="button" onclick={() => { expanded = false; refresh(); }}>Cancel</button>
        {:else}
          <button class="btn btn-secondary" type="button" onclick={() => { expanded = false; dismissed = true; message = ''; }}>Skip for now</button>
        {/if}
      </div>
      <p class="muted small">Saved in this browser only; nothing is shared or synced.</p>
      {#if message}<p class="form-message" class:error={messageIsError} role="status" aria-live="polite">{message}</p>{/if}
    </form>
  </section>
{/if}

<style>
  .onboarding-welcome { display: grid; gap: 10px; }
  .onboarding-intro { margin: 0; }
  .onboarding-summary-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .onboarding-summary-row p { margin: 0; }
  .onboarding-set { border: 1px solid var(--color-border-strong, rgba(127, 127, 127, 0.4)); border-radius: 10px; padding: 8px 12px; margin: 0; display: grid; gap: 4px; }
  .onboarding-set legend { font-weight: 600; padding-inline: 4px; }
  .onboarding-option { display: flex; align-items: center; gap: 8px; min-height: 32px; }
  .onboarding-appearance { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
  .swatch-dot { display: inline-block; width: 14px; height: 14px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, 0.25); }
  .form-message.error { color: #b3261e; }
</style>
