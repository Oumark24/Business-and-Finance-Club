export function initMotionEnhancements() {
  if (typeof document === 'undefined' || initMotionEnhancements.started) return;
  initMotionEnhancements.started = true;

  var systemMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var prefersReducedMotion = function () {
    return Boolean(systemMotionQuery && systemMotionQuery.matches)
      || document.documentElement.dataset.lookMotion === 'reduced';
  };
  var reduce = prefersReducedMotion();

  // 1. A compact top bar stays visible at the top, tucks away on downward
  // scroll, and returns as soon as the user reverses direction or focuses it.
  var bar = document.querySelector('.topbar');
  if (bar) {
    var previousY = window.scrollY || document.documentElement.scrollTop || 0;
    var previousDirection = 0;
    var directionDistance = 0;
    var setHidden = function (hidden) {
      var shouldHide = Boolean(hidden && !prefersReducedMotion());
      bar.classList.toggle('is-hidden', shouldHide);
      document.documentElement.classList.toggle('topbar-hidden', shouldHide);
    };
    var onScroll = function () {
      reduce = prefersReducedMotion();
      var currentY = window.scrollY || document.documentElement.scrollTop || 0;
      bar.classList.toggle('is-stuck', currentY > 8);
      var delta = currentY - previousY;
      if (reduce || currentY <= 24) {
        directionDistance = 0;
        previousDirection = 0;
        setHidden(false);
      } else if (delta) {
        var direction = Math.sign(delta);
        directionDistance = direction === previousDirection ? directionDistance + delta : delta;
        previousDirection = direction;
        if (directionDistance >= 8) setHidden(true);
        else if (direction < 0) setHidden(false);
      }
      previousY = currentY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    bar.addEventListener('focusin', function () { setHidden(false); });
    var onMotionPreferenceChange = function () {
      reduce = prefersReducedMotion();
      if (reduce) setHidden(false);
    };
    if (systemMotionQuery && systemMotionQuery.addEventListener) {
      systemMotionQuery.addEventListener('change', onMotionPreferenceChange);
    } else if (systemMotionQuery && systemMotionQuery.addListener) {
      systemMotionQuery.addListener(onMotionPreferenceChange);
    }
    new MutationObserver(onMotionPreferenceChange).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-look-motion']
    });
    onScroll();
  }

  // 2. Balances count up / down and flash on change.
  var NUM = /^(.*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/;
  function parse(text) {
    var m = NUM.exec(text);
    if (!m) return null;
    return { pre: m[1], num: parseFloat(m[2].replace(/,/g, '')), dec: (m[2].split('.')[1] || '').length, post: m[3] };
  }
  function fmt(p, v) {
    return p.pre + v.toLocaleString('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec }) + p.post;
  }
  function watchValue(el) {
    var shown = null, raf = 0, flashTimer = 0, obs;
    function write(s) { el.textContent = s; obs.takeRecords(); }
    obs = new MutationObserver(function () {
      var p = parse(el.textContent);
      if (!p) { shown = null; return; }
      if (raf) cancelAnimationFrame(raf);
      var from = shown === null ? 0 : shown;
      var to = p.num;
      shown = to;
      if (reduce || from === to) return;
      if (flashTimer) clearTimeout(flashTimer);
      el.classList.remove('tick-up', 'tick-down');
      if (from !== 0) {
        void el.offsetWidth;
        el.classList.add(to > from ? 'tick-up' : 'tick-down');
        flashTimer = setTimeout(function () { el.classList.remove('tick-up', 'tick-down'); }, 950);
      }
      var start = performance.now(), dur = 700;
      write(fmt(p, from));
      (function frame(now) {
        var t = Math.min(1, (now - start) / dur);
        var eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
        write(t === 1 ? fmt(p, to) : fmt(p, from + (to - from) * eased));
        if (t < 1) raf = requestAnimationFrame(frame);
      })(start);
    });
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    // A value that was already rendered before we started watching:
    var initial = parse(el.textContent);
    if (initial) { shown = initial.num; }
  }
  ['wallet-balance', 'savings-balance'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) watchValue(el);
  });

  // 3. Skeletons for "Loading…" placeholders + a soft pop for form messages.
  function markLoading(el) {
    var loading = /^Loading\b/i.test((el.textContent || '').trim());
    el.classList.toggle('is-loading', loading);
    if (loading) el.setAttribute('aria-busy', 'true'); else el.removeAttribute('aria-busy');
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.classList.contains('empty')) markLoading(root);
    var found = root.querySelectorAll ? root.querySelectorAll('.empty') : [];
    for (var i = 0; i < found.length; i++) markLoading(found[i]);
  }
  function pop(fm) {
    if (reduce || !fm.textContent.trim()) return;
    fm.classList.remove('pop');
    void fm.offsetWidth;
    fm.classList.add('pop');
  }
  scan(document.body);
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      for (var j = 0; j < r.addedNodes.length; j++) scan(r.addedNodes[j]);
      var host = r.target.nodeType === 3 ? r.target.parentElement : r.target;
      if (!host || !host.closest) continue;
      var empty = host.closest('.empty');
      if (empty) markLoading(empty);
      var fm = host.closest('.form-message');
      if (fm) pop(fm);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });

  // 4. Switching pages returns to the top (instead of landing mid-scroll).
  var ready = false;
  setTimeout(function () { ready = true; }, 800);
  var pageObs = new MutationObserver(function (records) {
    if (!ready) return;
    for (var i = 0; i < records.length; i++) {
      if (!records[i].target.hidden && window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
        return;
      }
    }
  });
  var pages = document.querySelectorAll('.portal-page');
  for (var k = 0; k < pages.length; k++) pageObs.observe(pages[k], { attributes: true, attributeFilter: ['hidden'] });
}
