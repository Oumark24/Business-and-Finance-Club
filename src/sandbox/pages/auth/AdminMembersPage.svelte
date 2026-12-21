<script>
  import { onMount } from 'svelte';
  import { sandboxFetch } from '../../api-client.js';
  import PageHeading from '../../components/PageHeading.svelte';

  let { identity } = $props();

  let members = $state([]);
  let events = $state([]);
  let query = $state('');
  let error = $state('');
  let notice = $state('');
  let loading = $state(true);

  const isAdmin = $derived(identity?.role === 'admin' && !identity?.synthetic);

  async function load() {
    error = '';
    try {
      const suffix = query ? `?q=${encodeURIComponent(query)}` : '';
      const [memberBody, auditBody] = await Promise.all([
        sandboxFetch(`/api/sandbox/admin/members${suffix}`, identity),
        sandboxFetch('/api/sandbox/admin/audit', identity)
      ]);
      members = memberBody.members;
      events = auditBody.events;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    if (isAdmin) load();
    else loading = false;
  });

  async function act(member, action, body) {
    error = '';
    notice = '';
    try {
      await sandboxFetch(`/api/sandbox/admin/members/${member.id}/${action}`, identity, {
        method: 'POST',
        body
      });
      notice = `${action} completed for ${member.alias}.`;
      await load();
    } catch (cause) {
      error = cause.message;
    }
  }

  function changeRole(member, event) {
    act(member, 'role', { role: event.currentTarget.value });
  }
</script>

<section class="portal-page" aria-labelledby="admin-heading">
  <PageHeading
    id="admin-heading"
    kicker="Restricted administration"
    title="Account management"
    subtitle="Membership, roles, and recovery actions are audited. Password hashes and private member finances are never shown."
    status="Administrator only"
  />
  {#if !isAdmin}
    <p class="auth-error" role="alert">Administrator access required.</p>
  {:else}
    <p>
      Signed in as administrator {identity.alias}. Passwords and password hashes are
      never visible here; password recovery only emails the member a link where they
      choose their own new password.
    </p>
    <form
      onsubmit={(event) => {
        event.preventDefault();
        load();
      }}
      class="admin-search"
    >
      <label>
        Search members
        <input name="q" bind:value={query} placeholder="username, alias, or email" />
      </label>
      <button type="submit">Search</button>
    </form>
    {#if error}<p class="auth-error" role="alert">{error}</p>{/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if loading}
      <p role="status">Loading members…</p>
    {:else}
      <div class="table-wrap">
        <table>
          <thead>
          <tr>
            <th>Username</th>
            <th>Alias</th>
            <th>Email</th>
            <th>Verified</th>
            <th>Role</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each members as member (member.id)}
            <tr>
              <td>{member.username}</td>
              <td>{member.alias}</td>
              <td>{member.email}</td>
              <td>{member.emailVerified ? 'yes' : 'no'}</td>
              <td>
                <label>
                  <span class="visually-hidden">Role for {member.alias}</span>
                  <select
                    value={member.role}
                    onchange={(event) => changeRole(member, event)}
                    disabled={member.id === identity.id}
                  >
                    <option value="member">member</option>
                    <option value="steward">steward</option>
                    <option value="teacher">teacher</option>
                    <option value="admin">admin</option>
                  </select>
                </label>
              </td>
              <td>{member.membershipStatus ?? 'none'}</td>
              <td>
                {#if member.id !== identity.id && member.membershipStatus}
                  <button
                    type="button"
                    onclick={() =>
                      act(member, member.membershipStatus === 'suspended' ? 'reactivate' : 'suspend')}
                  >
                    {member.membershipStatus === 'suspended' ? 'Reactivate' : 'Suspend'}
                  </button>
                  <button
                    type="button"
                    onclick={() => act(member, 'password-reset')}
                    disabled={!member.emailVerified}
                    title={member.emailVerified ? 'Email a recovery link to the member' : 'Member email not verified'}
                  >
                    Initiate password reset
                  </button>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
        </table>
      </div>

      <h3>Account-management audit log</h3>
      <ul class="audit-list">
        {#each events as event (event.id)}
          <li>
            {event.createdAt} — {event.action} by {event.adminAlias ?? 'unknown'}
            {#if event.targetAlias} on {event.targetAlias}{/if}
          </li>
        {:else}
          <li>No audit events yet.</li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>
