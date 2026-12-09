<script>
  import { onMount } from 'svelte';
  import { tick } from 'svelte';

  let goalFormOpen = $state(true);
</script>

<section class="portal-page" id="savings-page" data-portal-page="savings" hidden aria-label="Savings">
  <section id="savings-goals-view" aria-labelledby="savings-goals-title">
    <div class="section-title page-heading">
      <div class="page-heading-copy">
        <p class="page-kicker">Savings · practice targets</p>
        <h1 id="savings-goals-title">Savings</h1>
        <p class="page-subtitle">Set fictional targets, move practice Orbs from your local wallet, and preview how monthly contributions change the timeline.</p>
      </div>
      <span class="muted small" id="goal-section-note">Practice targets · browser only</span>
    </div>
    <div class="section-title savings-form-toggle"><button class="btn btn-secondary" type="button" id="savings-goal-form-toggle" onclick={() => (goalFormOpen = !goalFormOpen)}>{goalFormOpen ? 'Hide form' : '+ New goal'}</button></div>
    <div class="grid cards-two">
      <form class="panel form-card" id="savings-goal-form" hidden={!goalFormOpen}>
        <h2>Set a savings target</h2>
        <div class="card-intro">Create or edit a fictional target. Choose Add money on a goal card to move practice Orbs from your local wallet into savings.</div>
        <div class="field">
          <label for="savings-goal-name">Goal name</label>
          <input class="control" id="savings-goal-name" name="goalName" maxlength="80" autocomplete="off" placeholder="For example, club trip" required>
        </div>
        <div class="field">
          <label for="savings-goal-target">Target (fictional Orbs)</label>
          <input class="control tnum" id="savings-goal-target" name="target" type="number" min="0.01" max="90071992547409.91" step="0.01" inputmode="decimal" placeholder="0.00" required>
        </div>
        <div class="form-row">
          <button class="btn btn-primary full" type="submit" id="savings-goal-submit">Create savings goal</button>
          <button class="btn btn-secondary" type="button" id="savings-goal-cancel" hidden>Cancel edit</button>
        </div>
        <div class="form-message" id="savings-goal-message" role="status" aria-live="polite"></div>
      </form>
      <section class="panel portfolio-card" aria-labelledby="savings-goal-list-title">
        <h3 id="savings-goal-list-title">Your savings goals</h3>
        <div class="card-intro" id="goal-list-intro">Goal balances are earmarks within your local savings, capped at each target and protected from savings-to-wallet withdrawals. A fictional 2% APR applies to total savings; interest is credited to general savings, not individual goals. Older targets keep their shared-savings display until first funded.</div>
        <div id="savings-goal-list" class="activity-list">
          <div class="mh-empty-state">
            <h2>No savings targets yet</h2>
            <p>Create a practice target, then add fictional Orbs from your local wallet.</p>
            <button class="btn btn-secondary" type="button" data-goal-empty-action>Create a goal</button>
          </div>
        </div>
      </section>
    </div>
    <section class="panel savings-planner" aria-labelledby="savings-planner-title">
      <div class="section-title savings-planner-heading"><h3 id="savings-planner-title">Plan the trade-off</h3><span class="muted small">Fictional local estimate</span></div>
      <p class="card-intro">Choose a goal and a monthly amount to see a simple time estimate. The amount is shown as leaving your local wallet first; this does not predict real prices, income, or returns.</p>
      <div class="savings-planner-controls">
        <div class="field">
          <label for="savings-planner-goal">Goal to plan for</label>
          <select class="control" id="savings-planner-goal" aria-describedby="savings-planner-help"></select>
        </div>
        <div class="field">
          <label for="savings-planner-contribution">Monthly contribution (fictional Orbs)</label>
          <input class="control tnum" id="savings-planner-contribution" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="25.00" aria-describedby="savings-planner-help">
        </div>
      </div>
      <p class="muted small" id="savings-planner-help">This planner stays in this browser and does not move any Orbs.</p>
      <div class="savings-planner-result tnum" id="savings-planner-result" role="status" aria-live="polite">Add a goal and monthly amount to preview the trade-off.</div>
    </section>
    <dialog class="mh-contribution-sheet" id="goal-contribution-sheet" aria-labelledby="goal-contribution-title">
      <div class="mh-sheet__grabber" aria-hidden="true"></div>
      <div class="mh-sheet__head">
        <h2 class="mh-sheet__title" id="goal-contribution-title">Add money</h2>
        <button class="btn btn-secondary" type="button" id="goal-contribution-close">Close</button>
      </div>
      <p class="mh-sheet__goal" id="goal-contribution-goal">Choose a savings goal to continue.</p>
      <form class="mh-contribution-form" id="goal-contribution-form" data-goal-contribution>
        <div class="field">
          <label for="goal-contribution-amount">Amount (fictional Orbs)</label>
          <input class="control tnum" id="goal-contribution-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
        </div>
        <div class="mh-contribution-limits">
          <p>Available in wallet: <strong class="tnum" id="goal-contribution-wallet">◈0.00</strong></p>
          <p>Up to <strong class="tnum" id="goal-contribution-limit">◈0.00</strong> can go toward this goal.</p>
        </div>
        <p class="form-message mh-contribution-message" id="goal-contribution-message" role="status" aria-live="polite"></p>
        <button class="btn btn-primary full" id="goal-contribution-submit" type="submit">Add money</button>
      </form>
    </dialog>
  </section>
</section>
