<script>
  import { onMount } from 'svelte';
  import { sandboxFetch } from '../../api-client.js';

  let { onRegistered } = $props();

  // The public site key is safe to expose to the browser. The corresponding
  // secret is verified only by the Worker; no secret is shipped to Svelte.
  const turnstileSiteKey = String(
    import.meta.env?.VITE_TURNSTILE_SITE_KEY ??
    import.meta.env?.PUBLIC_TURNSTILE_SITE_KEY ??
    import.meta.env?.TURNSTILE_SITE_KEY ?? ''
  ).trim();
  let turnstileContainer = $state(null);
  let turnstileToken = $state('');
  let turnstileError = $state('');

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
  let resending = $state(false);
  let resendMessage = $state('');
  let resendError = $state('');
  let resendLink = $state('');
  let betaLink = $state('');

  function turnstileCallback(token) {
    turnstileToken = String(token ?? '');
    turnstileError = '';
  }

  function turnstileExpiredCallback() {
    turnstileToken = '';
  }

  function currentTurnstileToken() {
    if (turnstileSiteKey) {
      return turnstileToken || globalThis.turnstile?.getResponse?.() || '';
    }
    if (typeof document !== 'undefined') {
      const input = document.querySelector('input[name="cf-turnstile-response"]');
      if (input?.value) return input.value;
    }
    return '';
  }

  onMount(() => {
    if (!turnstileSiteKey) return;
    globalThis.sandboxTurnstileCallback = turnstileCallback;
    globalThis.sandboxTurnstileExpiredCallback = turnstileExpiredCallback;

    const render = () => {
      if (!turnstileContainer || !globalThis.turnstile?.render) return;
      globalThis.turnstile.render(turnstileContainer, {
        sitekey: turnstileSiteKey,
        callback: turnstileCallback,
        'expired-callback': turnstileExpiredCallback
      });
    };

    if (globalThis.turnstile?.render) {
      render();
      return;
    }

    let script = document.querySelector('script[data-sandbox-turnstile]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.sandboxTurnstile = 'true';
      document.head.append(script);
    }
    script.addEventListener('load', render, { once: true });
    script.addEventListener('error', () => {
      turnstileError = 'The security check could not be loaded. Please refresh and try again.';
    }, { once: true });

    return () => {
      if (globalThis.sandboxTurnstileCallback === turnstileCallback) {
        delete globalThis.sandboxTurnstileCallback;
      }
      if (globalThis.sandboxTurnstileExpiredCallback === turnstileExpiredCallback) {
        delete globalThis.sandboxTurnstileExpiredCallback;
      }
    };
  });

  async function resendVerification() {
    resending = true;
    resendMessage = '';
    resendError = '';
    resendLink = '';
    try {
      const body = await sandboxFetch('/api/sandbox/auth/resend-verification', null, {
        method: 'POST',
        body: { identifier: email }
      });
      resendMessage = body.message;
      if (body.verificationUrl) resendLink = body.verificationUrl;
    } catch (cause) {
      resendError = cause.message;
    } finally {
      resending = false;
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    error = '';
    resendMessage = '';
    resendError = '';
    const token = currentTurnstileToken();
    if (turnstileSiteKey && !token) {
      error = 'Complete the security check before creating an account.';
      return;
    }
    busy = true;
    try {
      const response = await fetch('/api/sandbox/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify({
          username,
          email,
          password,
          passwordConfirmation,
          ...(token ? { turnstileToken: token } : {})
        })
      });
      const body = await response.json();
      if (!response.ok) {
        const fields = body.fields ? Object.values(body.fields).filter(Boolean).join(' ') : '';
        throw new Error(fields || body.error || `Request failed with status ${response.status}`);
      }
      result = body;
      betaLink = body.verificationUrl || '';
      resendLink = '';
      resendMessage = '';
      resendError = '';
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
    Registration is open to anyone. After verifying your email and signing in,
    you can join the MHS ORBS public beta economy right away.
    Roles are assigned only by authorized administrators.
  </p>
  {#if result}
    <div class="auth-success" role="status">
      <h3>{result.duplicate ? 'Registration already received' : 'Account created'}</h3>
      {#if betaLink}
        <p>
          This public beta doesn't send email yet. Use this one-time link to verify
          <strong>{email}</strong>, then sign in.
        </p>
        <p>
          <a class="auth-beta-link" href={betaLink}>Verify my email</a>
        </p>
      {:else if result.duplicate && result.betaLinkVerification}
        <p>
          This registration was already received. Request a fresh verification link below if you still need to verify your email.
        </p>
      {:else if result.emailSent === false}
        <p class="auth-error" role="alert">
          Your account was created, but the verification email could not be sent: {result.emailError}
        </p>
      {:else if result.duplicate}
        <p>
          This registration was already received.
          {#if result.verificationRequired}You can request a new verification link below.{/if}
        </p>
      {:else}
        <p>
          Welcome, {result.alias}. We sent a verification link to <strong>{email}</strong>.
          You must verify your email before signing in.
        </p>
      {/if}
      {#if result.emailSent === false || (result.duplicate && result.verificationRequired)}
        <button type="button" onclick={resendVerification} disabled={resending}>
          {resending ? 'Sending…' : (result.betaLinkVerification ? 'Get a new verification link' : 'Resend verification email')}
        </button>
      {/if}
      {#if resendMessage}<p role="status">{resendMessage}</p>{/if}
      {#if resendLink}
        <p><a class="auth-beta-link" href={resendLink}>Verify my email</a></p>
      {/if}
      {#if resendError}<p class="auth-error" role="alert">{resendError}</p>{/if}
      {#if result.emailSetup}
        <details>
          <summary>Email setup instructions</summary>
          <pre>{result.emailSetup}</pre>
        </details>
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
      {#if turnstileSiteKey}
        <div class="sandbox-turnstile-field">
          <div bind:this={turnstileContainer} class="sandbox-turnstile" aria-label="Security check"></div>
          {#if turnstileError}<p class="auth-error" role="alert">{turnstileError}</p>{/if}
        </div>
      {/if}
      <button type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
    </form>
    {#if error}
      <p class="auth-error" role="alert">{error}</p>
    {/if}
    <p><a href="#/login">Already have an account? Sign in</a></p>
  {/if}
</section>
