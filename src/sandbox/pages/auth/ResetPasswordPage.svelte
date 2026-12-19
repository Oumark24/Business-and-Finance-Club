<script>
  import { sandboxFetch } from '../../api-client.js';

  let { token = '' } = $props();

  let password = $state('');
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
      await sandboxFetch('/api/sandbox/auth/reset-password', null, {
        method: 'POST',
        body: { token, newPassword: password, passwordConfirmation }
      });
      message = 'Your password has been changed. You can now sign in with your new password.';
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }
</script>

<section class="auth-page" aria-labelledby="reset-heading">
  <h2 id="reset-heading">Choose a new password</h2>
  {#if message}
    <p role="status">{message}</p>
    <p><a href="#/login">Go to sign in</a></p>
  {:else}
    <form onsubmit={submit}>
      <label>
        New password (12–128 characters)
        <input
          name="newPassword"
          type="password"
          bind:value={password}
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
      <button type="submit" disabled={busy || !token}>{busy ? 'Saving…' : 'Set new password'}</button>
    </form>
    {#if !token}
      <p class="auth-error" role="alert">This recovery link is missing its token.</p>
    {/if}
    {#if error}
      <p class="auth-error" role="alert">
        {error} — recovery links expire after 1 hour and can only be used once;
        <a href="#/forgot-password">request a new link</a>.
      </p>
    {/if}
  {/if}
</section>
