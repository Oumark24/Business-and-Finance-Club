import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { initButtonFeedback } from '../src/features/interaction/button-state.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setup() {
  const window = new Window();
  const doc = window.document;
  doc.body.innerHTML = `
    <form id="goal-form">
      <button class="btn btn-primary" type="submit" id="save">Save goal</button>
      <div class="form-message" id="goal-message" role="status" aria-live="polite"></div>
    </form>
    <form id="bare-form">
      <button class="btn" type="submit" id="no-feedback">No feedback element</button>
    </form>
    <button class="btn" type="submit" id="orphan">Outside any form</button>
    <button class="btn" type="button" id="plain">Not a submit</button>
  `;
  initButtonFeedback(doc, { clearMs: 30, timeoutMs: 60 });
  return { window, doc };
}

test('submit press enters the loading state and duplicate presses are ignored', async () => {
  const { window, doc } = setup();
  const btn = doc.getElementById('save');

  btn.click();
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'pressing a submit button should mark it busy');
  assert.equal(btn.getAttribute('data-state'), 'loading', 'the button should expose its loading state');

  btn.click();
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'a duplicate press must not restart or cancel the flow');
  assert.equal(btn.getAttribute('data-state'), 'loading');
  window.happyDOM.abort();
});

test('a success message settles the button and then clears', async () => {
  const { window, doc } = setup();
  const btn = doc.getElementById('save');
  const message = doc.getElementById('goal-message');

  btn.click();
  message.classList.add('success');
  message.textContent = 'Goal saved for this browser profile.';
  await sleep(10);

  assert.equal(btn.getAttribute('data-state'), 'success', 'confirmed results should surface the success edge');
  assert.equal(btn.getAttribute('aria-busy'), null, 'the loading state must clear once the result lands');

  await sleep(50);
  assert.equal(btn.getAttribute('data-state'), null, 'the success edge returns to normal');
  window.happyDOM.abort();
});

test('an error message marks the failed state', async () => {
  const { window, doc } = setup();
  const btn = doc.getElementById('save');
  const message = doc.getElementById('goal-message');

  btn.click();
  message.classList.add('error');
  message.textContent = 'Trade rejected: insufficient fictional Orbs.';
  await sleep(10);

  assert.equal(btn.getAttribute('data-state'), 'error', 'failures should surface the error edge');
  assert.equal(btn.getAttribute('aria-busy'), null);
  window.happyDOM.abort();
});

test('a cleared-then-written message keeps loading until the result arrives', async () => {
  const { window, doc } = setup();
  const btn = doc.getElementById('save');
  const message = doc.getElementById('goal-message');
  message.textContent = 'Previous result.';

  btn.click();
  message.textContent = '';
  await sleep(10);
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'clearing the old message must not end the flow');

  message.classList.add('success');
  message.textContent = 'Saved.';
  await sleep(10);
  assert.equal(btn.getAttribute('data-state'), 'success');
  window.happyDOM.abort();
});

test('a silent submit clears the loading state after the timeout', async () => {
  const { window, doc } = setup();
  const btn = doc.getElementById('save');

  btn.click();
  assert.equal(btn.getAttribute('aria-busy'), 'true');
  await sleep(90);

  assert.equal(btn.getAttribute('aria-busy'), null, 'the timeout must always release the button');
  assert.equal(btn.getAttribute('data-state'), null);
  window.happyDOM.abort();
});

test('buttons without inline feedback never enter the state machine', async () => {
  const { window, doc } = setup();

  doc.getElementById('no-feedback').click();
  doc.getElementById('orphan').click();
  doc.getElementById('plain').click();

  for (const id of ['no-feedback', 'orphan', 'plain']) {
    assert.equal(doc.getElementById(id).getAttribute('aria-busy'), null, `${id} should stay untouched`);
  }
  window.happyDOM.abort();
});
