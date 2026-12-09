/**
 * Top-center toast feedback (Dark Editorial interaction system).
 *
 * Mirrors a form's inline `.form-message` result as a transient toast so
 * actions confirm at the top of the screen without covering the top bar,
 * bottom navigation, or the controls that produced them. Inline messages
 * stay untouched — toasts are an addition, not a replacement. Success and
 * error use the spec tones; other updates render as neutral notes.
 */

const TONES = [
  ['error', 'Error', '!'],
  ['success', 'Success', '✓'],
  ['info', 'Info', 'i'],
  ['neutral', 'Note', '•']
];
const MAX_TOASTS = 3;
const LEAVE_MS = 300;

function toneFor(message) {
  return TONES.find(([tone]) => message.classList.contains(tone)) || TONES[3];
}

function ensureStack(doc) {
  let stack = doc.querySelector('.toast-stack');
  if (!stack) {
    stack = doc.createElement('div');
    stack.className = 'toast-stack';
    stack.setAttribute('role', 'status');
    stack.setAttribute('aria-live', 'polite');
    doc.body.append(stack);
  }
  return stack;
}

function showToast(doc, stack, text, [tone, label, glyph], { showMs, errorMs, nextFrame, schedule }) {
  while (stack.children.length >= MAX_TOASTS) stack.firstElementChild?.remove();

  const el = doc.createElement('div');
  el.className = `toast toast--${tone}`;
  const icon = doc.createElement('i');
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = glyph;
  const body = doc.createElement('div');
  const title = doc.createElement('b');
  title.textContent = label;
  const copy = doc.createElement('span');
  copy.textContent = text.length > 140 ? `${text.slice(0, 139)}…` : text;
  body.append(title, copy);
  el.append(icon, body);
  stack.append(el);

  nextFrame(() => nextFrame(() => el.classList.add('is-visible')));

  const lifetime = tone === 'error' ? errorMs : showMs;
  schedule(() => el.classList.add('is-leaving'), Math.max(lifetime - LEAVE_MS, 0));
  schedule(() => el.remove(), lifetime + LEAVE_MS);
}

export function initToastFeedback(rootDoc = document, { showMs = 2800, errorMs = 4500, frame, schedule = setTimeout } = {}) {
  if (!rootDoc || initialized(rootDoc)) return () => {};
  markInitialized(rootDoc);
  const MO = rootDoc.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (!MO) return () => {};
  const stack = ensureStack(rootDoc);
  const nextFrame =
    frame ??
    (rootDoc.defaultView?.requestAnimationFrame
      ? (fn) => rootDoc.defaultView.requestAnimationFrame(() => rootDoc.defaultView.requestAnimationFrame(fn))
      : (fn) => schedule(fn, 16));

  const observer = new MO((records) => {
    for (const record of records) {
      const target = record.target.nodeType === 3 ? record.target.parentElement : record.target;
      const message = target?.closest?.('.form-message');
      if (!message) continue;
      // A form inside a hidden page (or any hidden wrapper) was not visible to
      // the person using the app; its inline message must not surface as a
      // global toast. Boot-time panel setup writes such messages on every
      // visit and previously produced a wrong-context toast on whatever page
      // was actually open.
      if (message.closest('[hidden]')) continue;
      const text = (message.textContent || '').trim();
      if (!text) continue;
      showToast(rootDoc, stack, text, toneFor(message), { showMs, errorMs, nextFrame, schedule });
    }
  });
  observer.observe(rootDoc.body, { childList: true, characterData: true, subtree: true });
  return () => observer.disconnect();
}

const initializedDocs = new WeakSet();
function initialized(doc) {
  return initializedDocs.has(doc);
}
function markInitialized(doc) {
  initializedDocs.add(doc);
}
