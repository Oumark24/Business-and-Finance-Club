import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { initToastFeedback } from '../src/features/interaction/toast.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Logical-time clock: frame callbacks run immediately; timers fire via advance(ms). */
function manualClock() {
  const timers = [];
  let now = 0;
  return {
    frame: (fn) => fn(),
    schedule: (fn, ms) => {
      timers.push({ fn, at: now + ms });
      return timers.length;
    },
    advance(ms) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      for (const t of due) {
        timers.splice(timers.indexOf(t), 1);
        t.fn();
      }
    }
  };
}

function setup({ prefill = '' } = {}) {
  const window = new Window();
  const doc = window.document;
  const clock = manualClock();
  doc.body.innerHTML = `
    <form id="goal-form">
      <button class="btn btn-primary" type="submit" id="save">Save goal</button>
      <div class="form-message ${prefill}" id="goal-message" role="status" aria-live="polite">${prefill ? 'Existing content.' : ''}</div>
    </form>
  `;
  const dispose = initToastFeedback(doc, {
    showMs: 2800,
    errorMs: 4500,
    frame: clock.frame,
    schedule: clock.schedule
  });
  return { window, doc, clock, dispose };
}

async function write(doc, className, text) {
  const message = doc.getElementById('goal-message');
  message.className = `form-message ${className}`.trim();
  message.textContent = text;
  // happy-dom delivers MutationObserver records asynchronously.
  await sleep(20);
}

test('a success result mirrors as a toast with tone, glyph and aria-live stack', async () => {
  const { window, doc, dispose } = setup();
  try {
    await write(doc, 'success', 'Goal saved for this browser profile.');

    const stack = doc.querySelector('.toast-stack');
    assert.ok(stack, 'the toast stack should exist');
    assert.equal(stack.getAttribute('aria-live'), 'polite');

    const toast = stack.querySelector('.toast--success');
    assert.ok(toast, 'the success result should mirror as a success toast');
    assert.match(toast.textContent, /Success/);
    assert.match(toast.textContent, /Goal saved for this browser profile\./);
  } finally {
    dispose();
  }
});

test('errors use the error tone and outlive success toasts before dismissing', async () => {
  const { window, doc, clock, dispose } = setup();
  try {
    await write(doc, 'success', 'Saved.');
    await write(doc, 'error', 'Trade rejected: insufficient fictional Orbs.');

    assert.ok(doc.querySelector('.toast--error'), 'errors should mirror as error toasts');

    clock.advance(3200);
    assert.equal(doc.querySelector('.toast--success'), null, 'success toasts dismiss first');
    assert.ok(doc.querySelector('.toast--error'), 'error toasts stay longer');

    clock.advance(2000);
    assert.equal(doc.querySelector('.toast--error'), null, 'error toasts still dismiss');
  } finally {
    dispose();
  }
});

test('the stack keeps at most three toasts and shows the newest', async () => {
  const { window, doc, dispose } = setup();
  try {
    await write(doc, 'success', 'First result.');
    await write(doc, 'success', 'Second result.');
    await write(doc, 'success', 'Third result.');
    await write(doc, 'success', 'Fourth result.');

    const stack = doc.querySelector('.toast-stack');
    assert.ok(stack.children.length <= 3, 'no more than three toasts may stack');
    assert.match(stack.textContent, /Fourth result\./, 'the newest result stays visible');
  } finally {
    dispose();
  }
});

test('neutral updates render as neutral notes without success or error tone', async () => {
  const { window, doc, dispose } = setup();
  try {
    await write(doc, '', 'Draft kept in this browser.');
    assert.ok(doc.querySelector('.toast--neutral'), 'untoned updates should render as neutral notes');
  } finally {
    dispose();
  }
});

test('content that existed before init never toasts, and disposal stops mirroring', async () => {
  const { window, doc, dispose } = setup({ prefill: 'success' });
  try {
    assert.equal(doc.querySelector('.toast'), null, 'static inline copy must not mirror as a toast');

    dispose();
    await write(doc, 'error', 'Should not appear after disposal.');
    assert.equal(doc.querySelector('.toast'), null, 'a disposed observer stops mirroring');
  } finally {
    window.happyDOM.abort();
  }
});

test('long messages are truncated for the toast but the inline copy stays intact', async () => {
  const { window, doc, dispose } = setup();
  try {
    const long = 'x'.repeat(200);
    await write(doc, 'success', long);

    const toast = doc.querySelector('.toast--success');
    assert.equal(toast.querySelector('span').textContent.length, 140, 'the toast copy truncates at 140 characters');
    assert.equal(doc.getElementById('goal-message').textContent.length, 200, 'the inline message keeps its full text');
  } finally {
    dispose();
  }
});

test('messages written inside hidden containers never surface as toasts', async () => {
  const { window, doc, dispose } = setup();
  try {
    // Boot-time panel setup writes results into forms on pages that are not
    // open (for example the cash-flow property note while Home is visible).
    // The inline message must update; the global stack must stay silent.
    const hiddenPage = doc.createElement('section');
    hiddenPage.hidden = true;
    hiddenPage.innerHTML = '<div class="form-message" id="page-message" role="status" aria-live="polite"></div>';
    doc.body.append(hiddenPage);

    const hiddenMessage = hiddenPage.querySelector('.form-message');
    hiddenMessage.className = 'form-message';
    hiddenMessage.textContent = 'This is a comparison only; no property or payment exists until you choose Buy in simulation.';
    await sleep(20);

    assert.equal(doc.querySelector('.toast'), null, 'a message inside a hidden page must not mirror as a toast');

    // The same message on a visible page still mirrors.
    const visible = doc.createElement('div');
    visible.innerHTML = '<div class="form-message" id="visible-message" role="status" aria-live="polite"></div>';
    doc.body.append(visible);
    const visibleMessage = visible.querySelector('.form-message');
    visibleMessage.className = 'form-message';
    visibleMessage.textContent = 'Visible page result.';
    await sleep(20);

    const toast = doc.querySelector('.toast');
    assert.ok(toast, 'a message on a visible page still mirrors as a toast');
    assert.match(toast.textContent, /Visible page result\./);
  } finally {
    dispose();
  }
});
