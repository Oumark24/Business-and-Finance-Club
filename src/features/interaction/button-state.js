/**
 * Shared async button feedback (Dark Editorial interaction system).
 *
 * Spec contract for submit buttons that report through an inline
 * `.form-message` / `.status-box`: press -> loading (aria-busy, spinner,
 * duplicate presses ignored) -> success or error edge -> back to normal.
 * The simulation is local, so "result confirmed" means the form's own
 * feedback element received text; a timeout always clears the loading
 * state so a button can never stay stuck.
 */

const CLEAR_MS = 1500;
const TIMEOUT_MS = 4000;

function begin(btn) {
  btn.setAttribute('aria-busy', 'true');
  btn.setAttribute('data-state', 'loading');
}

function finish(btn) {
  const cleanup = btn.__mhFeedback;
  if (cleanup) {
    cleanup();
    delete btn.__mhFeedback;
  }
}

/* Settles a button from the current feedback element state. An empty
 * message keeps the loading state (submit handlers clear before writing). */
function settle(btn, feedback, obs, clearMs) {
  finish(btn);
  obs?.disconnect();
  if (btn.getAttribute('aria-busy') !== 'true') return;
  btn.removeAttribute('aria-busy');

  const text = (feedback?.textContent || '').trim();
  const isError = Boolean(feedback?.classList.contains('error'));
  const isSuccess = Boolean(feedback?.classList.contains('success'));

  if (!text || (!isError && !isSuccess)) {
    btn.removeAttribute('data-state');
    return;
  }
  btn.setAttribute('data-state', isError ? 'error' : 'success');
  setTimeout(() => {
    if (btn.getAttribute('data-state') !== 'loading') btn.removeAttribute('data-state');
  }, clearMs);
}

const initializedDocs = new WeakSet();

export function initButtonFeedback(rootDoc = document, { clearMs = CLEAR_MS, timeoutMs = TIMEOUT_MS } = {}) {
  if (!rootDoc || initializedDocs.has(rootDoc)) return;
  initializedDocs.add(rootDoc);
  // Resolve MutationObserver from the document's realm so the module works
  // both in the browser and in happy-dom based tests.
  const MO = rootDoc.defaultView?.MutationObserver ?? globalThis.MutationObserver;

  rootDoc.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      const btn = target && typeof target.closest === 'function' ? target.closest('button[type="submit"]') : null;
      if (!btn || btn.disabled) return;
      if (btn.getAttribute('aria-busy') === 'true') return; // block duplicate submits, keep focus
      if (btn.closest('[data-no-feedback]')) return;
      const form = btn.closest('form');
      if (!form) return;
      const feedback = form.querySelector('.form-message, .status-box');
      if (!feedback) return;

      begin(btn);
      if (!MO) return;
      const obs = new MO(() => {
        const text = (feedback.textContent || '').trim();
        if (text) settle(btn, feedback, obs, clearMs);
      });
      obs.observe(feedback, { childList: true, characterData: true, subtree: true });
      const timeout = setTimeout(() => settle(btn, null, obs, clearMs), timeoutMs);
      btn.__mhFeedback = () => clearTimeout(timeout);
    },
    true
  );
}
