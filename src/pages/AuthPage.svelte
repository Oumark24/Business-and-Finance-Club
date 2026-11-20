<section class="auth-layout" id="auth-view">
      <div class="hero-copy">
        <h1>Your club.<br>One shared ledger.</h1>
        <p>Create a student account to join the shared club economy, or sign in to your existing account.</p>
        <div class="hero-note"><strong>Simulated orbs are not cash.</strong> The member portal does not connect to banks, payments, or real securities.</div>
      </div>
      <section class="panel login-card" id="login-card" aria-labelledby="login-title">
        <h2 id="login-title">Sign in to MH Orbs</h2>
        <p class="muted small" id="login-intro">Sign in with the email and password you used to create your account.</p>
        <form id="login-form" novalidate>
          <div class="field">
            <label for="login-email">Email address</label>
            <input class="control" id="login-email" name="email" type="email" autocomplete="username" placeholder="you@example.com" required>
          </div>
          <div class="field">
            <label for="login-password">Password</label>
            <input class="control" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Your password" required>
          </div>
          <div class="login-actions">
            <button class="btn btn-primary full" id="login-button" type="submit">Sign in</button>
            <button class="btn btn-link" id="reset-button" type="button">Forgot your password?</button>
            <button class="btn btn-secondary full" id="show-signup-button" type="button">Create an account</button>
          </div>
          <div class="form-message" id="login-message" role="status" aria-live="polite"></div>
        </form>
        <form id="signup-form" hidden novalidate>
          <div class="wizard-progress" aria-hidden="true"><span id="signup-progress-bar"></span></div>
          <p class="wizard-step-copy" id="signup-step-copy" role="status" aria-live="polite">Step 1 of 2 · Your profile</p>
          <div class="signup-step" id="signup-step-one">
          <div class="field">
            <label for="signup-name">Display name</label>
            <input class="control" id="signup-name" name="display_name" type="text" autocomplete="name" maxlength="80" placeholder="Your name" required>
          </div>
          <div class="field">
            <label for="signup-email">Email address</label>
            <input class="control" id="signup-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <div class="field">
            <label for="signup-role">Account type</label>
            <select class="control" id="signup-role" name="account_type" required>
              <option value="student">Student</option>
              <option value="admin">Admin</option>
            </select>
            <span class="muted small">New accounts start with student access. Initial admin access is owner-only and one-time; later role changes require an existing admin.</span>
          </div>
            <button class="btn btn-primary full" id="signup-next-button" type="button">Continue</button>
          </div>
          <div class="signup-step" id="signup-step-two" hidden>
          <div class="field">
            <label for="signup-password">Choose a password</label>
            <input class="control" id="signup-password" name="new-password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
          </div>
          <div class="field">
            <label for="signup-password-confirm">Confirm password</label>
            <input class="control" id="signup-password-confirm" name="new-password-confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
          </div>
            <div class="signup-step-actions">
              <button class="btn btn-secondary" id="signup-back-button" type="button">Back</button>
              <button class="btn btn-primary full" id="signup-button" type="submit">Create account</button>
            </div>
          </div>
          <div class="login-actions"><button class="btn btn-link" id="show-signin-button" type="button">Already have an account? Sign in</button></div>
          <div class="form-message" id="signup-message" role="status" aria-live="polite"></div>
        </form>
        <div class="divider"></div>
        <div class="invite-note">Verify your email to join the shared economy. New member wallet and savings accounts start at zero. No student join code or officer approval is required.</div>
      </section>
      <section class="panel login-card" id="password-setup-card" hidden aria-labelledby="password-setup-title">
        <h2 id="password-setup-title">Set your password</h2>
        <p class="muted small">Choose a private password to finish setting up your account. It is sent only to Supabase Auth.</p>
        <form id="password-setup-form" novalidate>
          <div class="field">
            <label for="new-password">New password</label>
            <input class="control" id="new-password" name="new-password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
          </div>
          <div class="field">
            <label for="confirm-password">Confirm new password</label>
            <input class="control" id="confirm-password" name="new-password-confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
          </div>
          <div class="login-actions">
            <button class="btn btn-primary full" id="password-setup-button" type="submit">Save password</button>
          </div>
          <div class="form-message" id="password-setup-message" role="status" aria-live="polite"></div>
        </form>
      </section>
      <section class="panel login-card" id="initial-admin-claim-card" hidden aria-labelledby="initial-admin-claim-title">
        <h2 id="initial-admin-claim-title">Claim initial admin access</h2>
        <p class="muted small">This server-verified bootstrap is available only to the designated owner while no admin exists. All later role changes go through an existing admin.</p>
        <form id="initial-admin-claim-form" novalidate>
          <div class="field">
            <label for="admin-bootstrap-code">One-time admin code</label>
            <input class="control" id="admin-bootstrap-code" name="one-time-code" type="password" autocomplete="one-time-code" required>
          </div>
          <div class="login-actions">
            <button class="btn btn-primary full" id="initial-admin-claim-button" type="submit">Claim admin access</button>
            <button class="btn btn-link" id="continue-as-member-button" type="button">Continue as Student</button>
          </div>
          <div class="form-message" id="initial-admin-claim-message" role="status" aria-live="polite"></div>
        </form>
      </section>
    </section>
