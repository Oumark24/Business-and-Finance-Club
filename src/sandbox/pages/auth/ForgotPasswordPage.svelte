<script>
  import { sandboxFetch } from '../../api-client.js';

  let identifier = $state('');
  let message = $state('');
  let error = $state('');
  let setup = $state('');
  let busy = $state(false);

  async function submit(event) {
    event.preventDefault();
    message = '';
    error = '';
    setup = '';
    busy = true;
    try {
      const body = await sandboxFetch('/api/sandbox/auth/forgot-password', null, {
        method: 'POST',
        body: { identifier }
      });
      message = body.message;
    } catch (cause) {
      error = cause.message;
      if (cause.message === 'email_not_configured') setup = 'Email delivery is not configured on this deployment.';
    } finally {
      busy = false;
    }
  }
</script>

<section class="auth-page" aria-labelledby="forgot-heading">
  <h2 id="forgot-heading">Recover your password</h2>
  <p>
    Enter your username or email address. If the account exists, we send a
    recovery link to your registered email address. You will choose your own
    new password — no administrator can see or set it.
  </p>
  <form onsubmit={submit}>
    <label>
      Username or email
      <input name="identifier" bind:value={identifier} autocomplete="username" required />
    </label>
    <button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send recovery email'}</button>
  </form>
  {#if message}
    <p role="status">{message}</p>
  {/if}
  {#if error}
    <p class="auth-error" role="alert">{error}</p>
    {#if setup}<p>{setup}</p>{/if}
  {/if}
  <p><a href="#/login">Back to sign in</a></p>
</section>
