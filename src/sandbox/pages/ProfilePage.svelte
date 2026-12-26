<script>
  import { sandboxFetch } from '../api-client.js';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity, onSchoolChanged } = $props();

  let schoolCode = $state('');
  let error = $state('');
  let notice = $state('');
  let busy = $state(false);
  let memberships = $derived(identity.memberships ?? []);
  let synthetic = $derived(identity.synthetic === true);

  function errorMessage(cause) {
    const messages = {
      invalid_school_code: 'Enter a valid six- or seven-digit code for an active school.',
      rate_limited: 'Too many attempts. Please wait and try again.',
      no_membership: 'You are not a member of that school.',
      account_suspended: 'This school membership is suspended.',
      schema_not_available: 'School selection is unavailable until the database migration is applied.'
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
</script>

<section class="portal-page" aria-labelledby="profile-heading">
  <PageHeading
    id="profile-heading"
    kicker="Account · MHS ORBS"
    title="My Profile"
    subtitle="Your member identity and school-economy memberships."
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
