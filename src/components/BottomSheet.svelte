<script>
  import { onMount, tick } from 'svelte';

  let { term, definition } = $props();
  let isOpen = $state(false);
  let isVisible = $state(false);
  let triggerElement = $state(null);
  let sheetElement = $state(null);
  let hasHistoryEntry = false;

  async function openSheet(event) {
    if (isOpen) return;
    triggerElement = event.currentTarget;
    window.history.pushState({ ...(window.history.state ?? {}), sheet: 'glossary' }, '');
    hasHistoryEntry = true;
    isVisible = true;
    await tick();
    isOpen = true;
    await tick();
    sheetElement?.querySelector('.mh-sheet__title')?.focus({ preventScroll: true });
  }

  async function closeSheet(fromHistory = false) {
    if (!isOpen) return;
    isOpen = false;
    const shouldReturn = hasHistoryEntry && !fromHistory
      && window.history.state?.sheet === 'glossary';
    hasHistoryEntry = false;
    if (shouldReturn) window.history.back();
    await tick();
    triggerElement?.focus({ preventScroll: true });
    const duration = Number.parseFloat(getComputedStyle(sheetElement).transitionDuration);
    if (!Number.isFinite(duration) || duration === 0) isVisible = false;
  }

  function finishCloseTransition(event) {
    if (event.target === sheetElement && event.propertyName === 'transform' && !isOpen) {
      isVisible = false;
    }
  }

  function handlePopState() {
    if (isOpen) void closeSheet(true);
    else hasHistoryEntry = false;
  }

  function trapFocus(event) {
    if (!isOpen || event.key !== 'Tab') return;
    const heading = sheetElement?.querySelector('.mh-sheet__title');
    const focusable = [...(sheetElement?.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? [])];
    if (!focusable.length) {
      event.preventDefault();
      sheetElement?.focus({ preventScroll: true });
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === heading)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (!sheetElement?.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleKeydown(event) {
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      void closeSheet();
      return;
    }
    trapFocus(event);
  }

  onMount(() => {
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  });

  $effect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  });
</script>

<button
  class="mh-glossary-trigger"
  type="button"
  aria-haspopup="dialog"
  aria-controls="glossary-sheet"
  aria-expanded={isOpen}
  onclick={openSheet}
>{term}</button>

<div
  class="mh-sheet-root"
  id="glossary-sheet"
  data-open={isOpen}
  data-visible={isVisible}
  aria-hidden={!isOpen}
  inert={!isOpen}
  onkeydown={handleKeydown}
>
  <button class="mh-sheet__scrim" type="button" aria-label="Close glossary definition" tabindex="-1" onclick={() => closeSheet()}></button>
  <section
    class="mh-sheet"
    bind:this={sheetElement}
    role="dialog"
    aria-modal="true"
    aria-labelledby="glossary-sheet-title"
    tabindex="-1"
    ontransitionend={finishCloseTransition}
  >
    <div class="mh-sheet__grabber" aria-hidden="true"></div>
    <header class="mh-sheet__head">
      <h2 class="mh-sheet__title" id="glossary-sheet-title" tabindex="-1">{term}</h2>
    </header>
    <div class="mh-sheet__body"><p>{definition}</p></div>
    <footer class="mh-sheet__foot">
      <button class="btn btn-primary mh-sheet__button" type="button" onclick={() => closeSheet()}>Got it</button>
    </footer>
  </section>
</div>
