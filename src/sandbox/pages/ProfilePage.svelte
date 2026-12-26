<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity, onSchoolChanged } = $props();

  let schoolCode = $state('');
  let error = $state('');
  let notice = $state('');
  let busy = $state(false);
  let memberships = $derived(identity.memberships ?? []);
  let synthetic = $derived(identity.synthetic === true);

  let assignment = $state(null);
  let learningRecords = $state([]);
  let residentLoading = $state(true);
  let residentBusy = $state(false);
  let residentError = $state('');
  let residentNotice = $state('');
  let explanation = $state('');

  function errorMessage(cause) {
    const messages = {
      invalid_school_code: 'Enter a valid six- or seven-digit code for an active school.',
      rate_limited: 'Too many attempts. Please wait and try again.',
      no_membership: 'You are not a member of that school.',
      account_suspended: 'This school membership is suspended.',
      schema_not_available: 'School selection is unavailable until the database migration is applied.',
      onboarding_incomplete: 'Complete the required onboarding before investigating a resident.',
      forbidden: 'Your school membership does not authorize this resident request.'
    };
    return messages[cause.code] ?? cause.message ?? 'The request could not be completed.';
  }

  async function joinSchool(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    try {
      const body = await sandboxFetch('/api/sandbox/auth/join-school', identity, {
        method: 'POST',
        body: { schoolCode }
      });
      schoolCode = '';
      notice = body.joined ? 'School membership created.' : 'School membership confirmed.';
      await onSchoolChanged?.(body);
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      busy = false;
    }
  }

  async function selectSchool(seasonId) {
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    try {
      await sandboxFetch('/api/sandbox/auth/select-school', identity, {
        method: 'POST',
        body: { seasonId }
      });
      await onSchoolChanged?.();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      busy = false;
    }
  }

  async function loadResident() {
    if (!identity.seasonId && !synthetic) {
      residentLoading = false;
      assignment = null;
      learningRecords = [];
      return;
    }
    residentLoading = true;
    residentError = '';
    try {
      const [assignmentResult, learningResult] = await Promise.all([
        sandboxFetch('/api/sandbox/residents/assignment?history=1', identity),
        sandboxFetch('/api/sandbox/residents/learning', identity)
      ]);
      assignment = assignmentResult.assignment;
      learningRecords = learningResult.records ?? [];
    } catch (cause) {
      residentError = errorMessage(cause);
    } finally {
      residentLoading = false;
    }
  }

  async function assignResident() {
    if (residentBusy) return;
    residentBusy = true;
    residentError = '';
    residentNotice = '';
    try {
      const result = await sandboxFetch('/api/sandbox/residents/assignments', identity, { method: 'POST', body: {} });
      assignment = result.assignment;
      residentNotice = 'A new resident assignment is active. The previous resident remains in the economy.';
      await loadResident();
    } catch (cause) {
      residentError = errorMessage(cause);
    } finally {
      residentBusy = false;
    }
  }

  async function submitReflection(event) {
    event.preventDefault();
    if (residentBusy || !assignment) return;
    residentBusy = true;
    residentError = '';
    residentNotice = '';
    try {
      const result = await sandboxFetch('/api/sandbox/residents/learning/reflections', identity, {
        method: 'POST',
        body: { assignmentId: assignment.assignmentId, explanation }
      });
      explanation = '';
      residentNotice = `Reflection saved. Feedback provider: ${result.record.provider}.`;
      await loadResident();
    } catch (cause) {
      residentError = errorMessage(cause);
    } finally {
      residentBusy = false;
    }
  }

  async function requestAssessment() {
    if (residentBusy) return;
    residentBusy = true;
    residentError = '';
    residentNotice = '';
    try {
      const result = await sandboxFetch('/api/sandbox/residents/learning/assessment', identity, {
        method: 'POST', body: {}
      });
      residentNotice = `Learning assessment saved: ${result.assessment.score}/100, based on investigation and reflection.`;
      await loadResident();
    } catch (cause) {
      residentError = errorMessage(cause);
    } finally {
      residentBusy = false;
    }
  }

  onMount(loadResident);
</script>

<section class="portal-page" aria-labelledby="profile-heading">
  <PageHeading
    id="profile-heading"
    kicker="Account · MHS ORBS"
    title="My Profile"
    subtitle="Your member identity, school-economy memberships, and resident learning record."
    status={identity.role ?? 'No school'}
  />

  <section class="panel" aria-label="Member identity">
    <dl class="snapshot-grid">
      <dt>Alias</dt>
      <dd>{identity.alias}</dd>
      <dt>Role</dt>
      <dd>{identity.role ?? 'No school role'}</dd>
      <dt>Membership</dt>
      <dd>{identity.membershipStatus ?? 'none'}</dd>
      {#if identity.schoolName}<dt>Current school</dt><dd>{identity.schoolName}</dd>{/if}
    </dl>
  </section>

  <section class="panel" aria-labelledby="resident-heading">
    <h3 id="resident-heading">Resident investigation</h3>
    <p>Residents keep their own financial history after an assignment ends. A new assignment never transfers their money or assets.</p>
    {#if residentLoading}
      <p role="status">Loading your resident assignment…</p>
    {:else if assignment}
      <dl class="snapshot-grid">
        <dt>Resident</dt><dd>{assignment.resident.alias}</dd>
        <dt>Background</dt><dd>{assignment.resident.background || 'Detailed resident'}</dd>
        <dt>Available cash</dt><dd>{formatOrbs(assignment.resident.availableCash)}</dd>
        <dt>Net worth</dt><dd>{formatOrbs(assignment.resident.netWorth)}</dd>
        <dt>Assignment</dt><dd>#{assignment.assignmentIndex} · {assignment.schoolSessionDays} school-session days</dd>
      </dl>
      {#if assignment.resident.recentActivity.length > 0}
        <h4>Recent recorded activity</h4>
        <ul>
          {#each assignment.resident.recentActivity as activity (activity.entryId)}
            <li><strong>{activity.memo}</strong><span>{activity.occurredAt}</span></li>
          {/each}
        </ul>
      {/if}
      <form onsubmit={submitReflection}>
        <label>
          What do you think happened?
          <textarea bind:value={explanation} maxlength="2000" required placeholder="Explain the money moving in and out, then identify a trade-off to investigate."></textarea>
        </label>
        <button type="submit" disabled={residentBusy || explanation.trim().length === 0}>Save reflection</button>
      </form>
    {:else}
      <p>No active resident assignment yet. Assign one to begin investigating a persistent resident.</p>
    {/if}
    <button type="button" onclick={assignResident} disabled={residentBusy}>
      {residentBusy ? 'Working…' : assignment ? 'Assign a different resident' : 'Assign resident'}
    </button>
    <button type="button" onclick={requestAssessment} disabled={residentBusy}>Save learning assessment</button>
    {#if residentError}<p class="auth-error" role="alert">{residentError}</p>{/if}
    {#if residentNotice}<p role="status">{residentNotice}</p>{/if}

    {#if learningRecords.length > 0}
      <h4>Learning record</h4>
      <ul aria-label="Your learning reflections">
        {#each learningRecords as record (record.recordId)}
          <li>
            <strong>Your explanation:</strong> {record.memberExplanation}
            <span>Feedback ({record.provider}): {record.aiFeedback}</span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if !synthetic}
    <section class="panel" aria-labelledby="school-access-heading">
      <h3 id="school-access-heading">School access</h3>
      <p>Account creation and school membership are separate. Join with your school’s six- or seven-digit access code.</p>

      {#if memberships.length > 0}
        <ul aria-label="Your school memberships">
          {#each memberships as membership (membership.seasonId)}
            <li>
              <strong>{membership.schoolName}</strong>
              <span>{membership.status} · {membership.role}</span>
              {#if membership.seasonId !== identity.seasonId && membership.status === 'active' && membership.seasonStatus === 'active'}
                <button type="button" onclick={() => selectSchool(membership.seasonId)} disabled={busy}>Open school</button>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p>You do not have a school membership yet.</p>
      {/if}

      <form onsubmit={joinSchool}>
        <label>
          School access code
          <input
            name="schoolCode"
            bind:value={schoolCode}
            inputmode="numeric"
            pattern="[0-9]{6,7}"
            minlength="6"
            maxlength="7"
            autocomplete="off"
            required
          />
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Working…' : 'Join school'}</button>
      </form>
      {#if error}<p class="auth-error" role="alert">{error}</p>{/if}
      {#if notice}<p role="status">{notice}</p>{/if}
    </section>
  {/if}

  <p class="status-box">
    Your personal financial records are private. Business permissions are enforced separately by the server.
  </p>
</section>
