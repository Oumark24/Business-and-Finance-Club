<script>
  import { sandboxFetch } from '../../api-client.js';

  let { onRegistered } = $props();

  // Idempotency key is generated once per form session so repeated clicks or
  // retries never create duplicate accounts.
  const idempotencyKey = crypto.randomUUID();

  let username = $state('');
  let email = $state('');
  let password = $state('');
  let passwordConfirmation = $state('');
  let error = $state('');
  let busy = $state(false);
  let result = $state(null);

  async function submit(event) {
    event.preventDefault();
    error = '';
    busy = true;
    try {
      const response = await fetch('/api/sandbox/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify({ username, email, password, passwordConfirmation })
      });
      const body = await response.json();
      if (!response.ok) {
        const fields = body.fields ? Object.values(body.fields).filter(Boolean).join(' ') : '';
        throw new Error(fields || body.error || `Request failed with status ${response.status}`);
      }
      result = body;
      onRegistered?.(body);
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }
</script>

<section class="auth-page" aria-labelledby="register-heading">
  <h2 id="register-heading">Create your account</h2>
  <p>
    Registration is open to anyone. Every new account receives the ordinary
    member role; roles are assigned only by authorized administrators.
  </p>
  {#if result}
    <div class="auth-success" role="status">
      <h3>Account created</h3>
      <p>
        Welcome, {result.alias}. We sent a verification link to <strong>{email}</strong>.
        You must verify your email before signing in.
      </p>
      {#if result.emailSent === false}
        <p class="auth-error" role="alert">
          The verification email could not be sent: {result.emailError}
        </p>
        {#if result.emailSetup}
          <details>
            <summary>Email setup instructions</summary>
            <pre>{result.emailSetup}</pre>
          </details>
        {/if}
      {/if}
      <p><a href="#/login">Go to sign in</a></p>
    </div>
  {:else}
    <form onsubmit={submit}>
      <label>
        Username
        <input
          name="username"
          bind:value={username}
          autocomplete="username"
          minlength="3"
          maxlength="30"
          required
        />
      </label>
      <label>
        Email address
        <input name="email" type="email" bind:value={email} autocomplete="email" required />
      </label>
      <label>
        Password (12–128 characters)
        <input
          name="password"
          type="password"
          bind:value={password}
          autocomplete="new-password"
          minlength="12"
          maxlength="128"
          required
        />
      </label>
      <label>
        Confirm password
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
      <button type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
    </form>
    {#if error}
      <p class="auth-error" role="alert">{error}</p>
    {/if}
    <p><a href="#/login">Already have an account? Sign in</a></p>
  {/if}
</section>
