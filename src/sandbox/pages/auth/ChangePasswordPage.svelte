<script>
  import { sandboxFetch } from '../../api-client.js';

  let { identity, onChanged } = $props();

  let currentPassword = $state('');
  let newPassword = $state('');
  let passwordConfirmation = $state('');
  let message = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(event) {
    event.preventDefault();
    message = '';
    error = '';
    busy = true;
    try {
      await sandboxFetch('/api/sandbox/auth/change-password', identity, {
        method: 'POST',
        body: { currentPassword, newPassword, passwordConfirmation }
      });
      message = 'Password changed. Other sessions have been signed out.';
      currentPassword = '';
      newPassword = '';
      passwordConfirmation = '';
      onChanged?.();
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }
</script>

<section class="auth-page" aria-labelledby="change-heading">
  <h2 id="change-heading">Change your password</h2>
  <p>Signed in as {identity?.alias}. Confirm your current password to choose a new one.</p>
  <form onsubmit={submit}>
    <label>
      Current password
      <input
        name="currentPassword"
        type="password"
        bind:value={currentPassword}
        autocomplete="current-password"
        required
      />
    </label>
    <label>
      New password (12–128 characters)
      <input
        name="newPassword"
        type="password"
        bind:value={newPassword}
        autocomplete="new-password"
        minlength="12"
        maxlength="128"
        required
      />
    </label>
    <label>
      Confirm new password
      <input
        name="passwordConfirmation"
        type="password"
        bind:value={passwordConfirmation}
        autocomplete="new-password"
        minlength="12"
        maxlength="128"
        required
      />
    </label>
    <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
  </form>
  {#if message}<p role="status">{message}</p>{/if}
  {#if error}<p class="auth-error" role="alert">{error}</p>{/if}
</section>
