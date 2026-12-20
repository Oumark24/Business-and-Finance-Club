<script>
  import { sandboxFetch } from '../../api-client.js';

  let { onLoggedIn, notice = '' } = $props();

  let identifier = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    error = '';
    busy = true;
    try {
      const body = await sandboxFetch('/api/sandbox/auth/login', null, {
        method: 'POST',
        body: { identifier, password }
      });
      onLoggedIn(body.member);
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }
</script>

<section class="auth-page" aria-labelledby="login-heading">
  <h2 id="login-heading">Sign in</h2>
  <p>Use your username or email address and your password.</p>
  {#if notice}
    <p role="status">{notice}</p>
  {/if}
  <form onsubmit={submit}>
    <label>
      Username or email
      <input name="identifier" bind:value={identifier} autocomplete="username" required />
    </label>
    <label>
      Password
      <input
        name="password"
        type="password"
        bind:value={password}
        autocomplete="current-password"
        required
      />
    </label>
    <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
  </form>
  {#if error}
    <p class="auth-error" role="alert">{error}</p>
    {#if error === 'email_not_verified'}
      <p>
        Need a new verification link?
        <a href="#/forgot-password">Recover your account</a> or register again to resend it.
      </p>
    {/if}
  {/if}
  <p>
    <a href="#/forgot-password">Forgot your password?</a> ·
    <a href="#/register">Create an account</a>
  </p>
</section>
