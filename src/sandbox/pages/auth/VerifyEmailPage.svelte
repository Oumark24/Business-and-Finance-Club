<script>
  import { onMount } from 'svelte';
  import { sandboxFetch } from '../../api-client.js';

  let { token = '' } = $props();

  let status = $state('verifying');
  let message = $state('');
  let identifier = $state('');
  let resendMessage = $state('');

  onMount(async () => {
    if (!token) {
      status = 'error';
      message = 'missing_token';
      return;
    }
    try {
      await sandboxFetch('/api/sandbox/auth/verify-email', null, {
        method: 'POST',
        body: { token }
      });
      status = 'success';
    } catch (cause) {
      status = 'error';
      message = cause.message;
    }
  });

  async function resend(event) {
    event.preventDefault();
    resendMessage = '';
    try {
      const body = await sandboxFetch('/api/sandbox/auth/resend-verification', null, {
        method: 'POST',
        body: { identifier }
      });
      resendMessage = body.message;
    } catch (cause) {
      resendMessage = cause.message;
    }
  }
</script>

<section class="auth-page" aria-labelledby="verify-heading">
  <h2 id="verify-heading">Email verification</h2>
  {#if status === 'verifying'}
    <p role="status">Verifying your email address…</p>
  {:else if status === 'success'}
    <p role="status">Your email address is verified. You can now sign in.</p>
    <p><a href="#/login">Go to sign in</a></p>
  {:else}
    <p class="auth-error" role="alert">
      This verification link is invalid, expired, or already used: {message}
    </p>
    <form onsubmit={resend}>
      <label>
        Username or email to resend the verification link
        <input name="identifier" bind:value={identifier} required />
      </label>
      <button type="submit">Resend verification email</button>
    </form>
    {#if resendMessage}
      <p role="status">{resendMessage}</p>
    {/if}
  {/if}
</section>
