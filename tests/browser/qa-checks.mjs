const STYLE_IDS = Object.freeze([
  'minimalism',
  'flat-design',
  'material-design',
  'fluent-design',
  'glassmorphism',
  'liquid-glass',
  'neumorphism',
  'claymorphism',
  'neo-brutalism',
  'cyberpunk',
  'y2k-retro-futurism',
  'bento-grid',
  'aurora-ui',
  'isometric-soft-3d'
]);

const TEXT_SAMPLES = Object.freeze([
  '.hero-note',
  '.hero-note strong',
  '.footer',
  '.look-studio-head p',
  '.look-card-heading p',
  '.look-choice',
  '.look-choice small',
  '.look-gallery-empty',
  '.look-message',
  '.status-box',
  '.form-message',
  '.market-disclaimer'
]);

const INTERACTIVE = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]';
const MOTION_ELEMENTS = '.btn, .nav-tab, .admin-tab, .mobile-nav-tab, .control, .copy-btn, .look-choice, .portal-nav, .spin';
const REDUCED_MOTION_LIMIT_MS = 1;

export function parseCssColor(value) {
  const color = String(value ?? '').trim().toLowerCase();
  if (color === 'transparent') return [0, 0, 0, 0];

  const hex = color.match(/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i);
  if (hex) {
    const raw = hex[1];
    const full = raw.length <= 4 ? [...raw].map((part) => `${part}${part}`).join('') : raw;
    const channels = [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16) / 255);
    const alpha = full.length === 8 ? Number.parseInt(full.slice(6, 8), 16) / 255 : 1;
    return [...channels, alpha];
  }

  const rgb = color.match(/^rgba?\((.*)\)$/i);
  if (!rgb) return null;
  const parts = rgb[1].replaceAll('/', ' ').split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channels = parts.slice(0, 3).map((part) => {
    const number = Number.parseFloat(part);
    return part.endsWith('%') ? number / 100 : number / 255;
  });
  const alphaPart = parts[3] ?? '1';
  const alphaNumber = Number.parseFloat(alphaPart);
  const alpha = alphaPart.endsWith('%') ? alphaNumber / 100 : alphaNumber;
  if ([...channels, alpha].some((part) => !Number.isFinite(part))) return null;
  return [...channels.map((part) => Math.min(1, Math.max(0, part))), Math.min(1, Math.max(0, alpha))];
}

function composite(foreground, background) {
  const alpha = foreground[3] + background[3] * (1 - foreground[3]);
  if (alpha === 0) return [0, 0, 0, 0];
  return [0, 1, 2].map((channel) => (
    (foreground[channel] * foreground[3] + background[channel] * background[3] * (1 - foreground[3])) / alpha
  )).concat(alpha);
}

function luminance(color) {
  const linear = (value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
}

export function contrastRatio(foreground, background) {
  const first = Array.isArray(foreground) ? foreground : parseCssColor(foreground);
  const second = Array.isArray(background) ? background : parseCssColor(background);
  if (!first || !second) return null;
  const visibleForeground = first[3] < 1 ? composite(first, second) : first;
  const values = [luminance(visibleForeground), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

export function accessibleName(element) {
  if (!element) return '';
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const names = labelledBy.split(/\s+/)
      .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean);
    if (names.length) return names.join(' ');
  }

  const ariaLabel = element.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel;

  if (element.labels?.length) {
    const label = [...element.labels].map((item) => item.textContent?.trim() ?? '').filter(Boolean).join(' ');
    if (label) return label;
  }

  const alt = element.getAttribute('alt')?.trim();
  if (alt) return alt;

  if (/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)) {
    const type = element.getAttribute('type')?.toLowerCase();
    if (['button', 'submit', 'reset', 'image'].includes(type ?? '')) {
      const value = element.getAttribute('value')?.trim();
      if (value) return value;
    }
    return element.getAttribute('title')?.trim() ?? '';
  }

  const text = element.textContent?.trim();
  if (text) return text.replace(/\s+/g, ' ');
  return element.getAttribute('title')?.trim() ?? '';
}

function isVisible(element, windowRef) {
  if (!element || element.closest('[hidden], [aria-hidden="true"]')) return false;
  const style = windowRef.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function paintedBackground(element, documentRef, windowRef) {
  const chain = [];
  for (let current = element; current?.nodeType === 1; current = current.parentElement) {
    chain.push(current);
    if (current === documentRef.documentElement) break;
  }

  let color = [1, 1, 1, 1];
  let gradientBackdrop = false;
  for (const current of chain.reverse()) {
    const style = windowRef.getComputedStyle(current);
    if (style.backgroundImage && style.backgroundImage !== 'none') gradientBackdrop = true;
    const layer = parseCssColor(style.backgroundColor);
    if (layer && layer[3] > 0) color = composite(layer, color);
  }
  return { color, gradientBackdrop };
}

function contrastForElement(element, documentRef, windowRef, pseudo = null) {
  const style = pseudo ? windowRef.getComputedStyle(element, pseudo) : windowRef.getComputedStyle(element);
  const foreground = parseCssColor(style.color);
  const background = paintedBackground(element, documentRef, windowRef);
  const ratio = foreground ? contrastRatio(foreground, background.color) : null;
  const fontSize = Number.parseFloat(style.fontSize) || 16;
  const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
  const largeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
  const minimum = largeText ? 3 : 4.5;
  return {
    foreground: style.color,
    background: `rgb(${background.color.slice(0, 3).map((channel) => Math.round(channel * 255)).join(', ')})`,
    ratio: ratio === null ? null : Number(ratio.toFixed(2)),
    minimum,
    gradientBackdrop: background.gradientBackdrop,
    passed: ratio !== null && ratio >= minimum
  };
}

export function collectContrastChecks(documentRef = globalThis.document, windowRef = globalThis.window) {
  const checked = [];
  const seen = new Set();
  for (const selector of TEXT_SAMPLES) {
    for (const element of documentRef.querySelectorAll(selector)) {
      if (seen.has(element) || !isVisible(element, windowRef) || !element.textContent?.trim()) continue;
      seen.add(element);
      const result = contrastForElement(element, documentRef, windowRef);
      checked.push({ selector, text: element.textContent.trim().replace(/\s+/g, ' ').slice(0, 90), ...result });
    }
  }

  for (const element of documentRef.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (!isVisible(element, windowRef) || !element.getAttribute('placeholder')?.trim()) continue;
    const result = contrastForElement(element, documentRef, windowRef, '::placeholder');
    checked.push({ selector: `${element.tagName.toLowerCase()}::placeholder`, text: element.getAttribute('placeholder'), ...result });
  }

  const customColors = [];
  const rootStyle = windowRef.getComputedStyle(documentRef.documentElement);
  for (const name of ['primary', 'secondary', 'accent']) {
    const foreground = rootStyle.getPropertyValue(`--look-color-${name}`).trim();
    const background = rootStyle.getPropertyValue(`--look-color-on-${name}`).trim();
    if (!foreground || !background) continue;
    const ratio = contrastRatio(background, foreground);
    customColors.push({ token: name, foreground: background, background, ratio: ratio === null ? null : Number(ratio.toFixed(2)), minimum: 4.5, passed: ratio !== null && ratio >= 4.5 });
  }

  const issues = checked.filter((item) => !item.passed);
  const customColorIssues = customColors.filter((item) => !item.passed);
  return { passed: issues.length === 0 && customColorIssues.length === 0, checked, customColors, issues, customColorIssues };
}

export function collectResponsiveChecks(documentRef = globalThis.document, windowRef = globalThis.window) {
  const viewportWidth = windowRef.innerWidth;
  const documentWidth = Math.max(documentRef.documentElement.scrollWidth, documentRef.body?.scrollWidth ?? 0);
  const overflow = Math.max(0, documentWidth - viewportWidth);
  const unnamedControls = [...documentRef.querySelectorAll(INTERACTIVE)]
    .filter((element) => isVisible(element, windowRef) && !accessibleName(element))
    .map((element) => ({ tag: element.tagName.toLowerCase(), type: element.getAttribute('type'), id: element.id || null }));
  const undersizedTargets = viewportWidth <= 760
    ? [...documentRef.querySelectorAll(INTERACTIVE)]
      .filter((element) => isVisible(element, windowRef))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width < 44 || rect.height < 44)
      .map(({ element, rect }) => ({
        name: accessibleName(element),
        tag: element.tagName.toLowerCase(),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      }))
    : [];
  const mobileNav = viewportWidth <= 760 ? documentRef.querySelector('#public-mobile-primary-nav') : null;
  const mobileNavRect = mobileNav?.getBoundingClientRect();
  const obscuredFooterContent = mobileNavRect && isVisible(mobileNav, windowRef)
    ? [...documentRef.querySelectorAll('.public-access-shell .footer .footer-inner > *')]
      .filter((element) => {
        if (!element.textContent?.trim() || !isVisible(element, windowRef)) return false;
        const rect = element.getBoundingClientRect();
        return rect.left < mobileNavRect.right && rect.right > mobileNavRect.left
          && rect.top < mobileNavRect.bottom && rect.bottom > mobileNavRect.top;
      })
      .map((element) => element.textContent.trim().replace(/\s+/g, ' ').slice(0, 120))
    : [];
  return {
    viewportWidth,
    documentWidth,
    horizontalOverflow: overflow,
    unnamedControls,
    undersizedTargets,
    obscuredFooterContent,
    passed: overflow === 0 && unnamedControls.length === 0
      && undersizedTargets.length === 0 && obscuredFooterContent.length === 0
  };
}

function durationInMilliseconds(value) {
  const text = value.trim().toLowerCase();
  if (text.endsWith('ms')) return Number.parseFloat(text);
  if (text.endsWith('s')) return Number.parseFloat(text) * 1000;
  return Number.parseFloat(text) || 0;
}

export function collectReducedMotionChecks(documentRef = globalThis.document, windowRef = globalThis.window) {
  const preference = windowRef.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (!preference?.matches) return { emulated: false, passed: null, issues: [] };
  const issues = [];
  const checked = [];
  for (const element of documentRef.querySelectorAll(MOTION_ELEMENTS)) {
    if (!isVisible(element, windowRef) && element.className !== 'spin') continue;
    const style = windowRef.getComputedStyle(element);
    const transitions = style.transitionDuration.split(',').map(durationInMilliseconds);
    const animations = style.animationDuration.split(',').map(durationInMilliseconds);
    const maximum = Math.max(0, ...transitions, ...animations);
    const entry = {
      selector: element.className?.toString() || element.tagName.toLowerCase(),
      transition: style.transitionDuration,
      animation: style.animationDuration,
      maximumMs: Number(maximum.toFixed(3))
    };
    checked.push(entry);
    if (maximum > REDUCED_MOTION_LIMIT_MS) issues.push(entry);
  }
  return { emulated: true, passed: issues.length === 0, checked, issues };
}

export function collectFocusCheck(documentRef = globalThis.document, windowRef = globalThis.window) {
  const element = documentRef.activeElement;
  if (!element || element === documentRef.body || element === documentRef.documentElement || !isVisible(element, windowRef)) {
    return { checked: false, passed: null, reason: 'No visible keyboard focus target is active.' };
  }
  const style = windowRef.getComputedStyle(element);
  const outlineWidth = Number.parseFloat(style.outlineWidth) || 0;
  const outlineVisible = style.outlineStyle !== 'none' && outlineWidth >= 2 && parseCssColor(style.outlineColor)?.[3] > 0;
  const shadowVisible = style.boxShadow !== 'none';
  const focusVisible = element.matches(':focus-visible');
  return {
    checked: true,
    passed: focusVisible && (outlineVisible || shadowVisible),
    name: accessibleName(element),
    focusVisible,
    outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
    boxShadow: style.boxShadow
  };
}

function styleSignature(element, windowRef) {
  if (!element) return 'missing';
  const style = windowRef.getComputedStyle(element);
  return JSON.stringify([
    style.backgroundColor,
    style.backgroundImage,
    style.color,
    style.borderColor,
    style.borderWidth,
    style.borderStyle,
    style.borderRadius,
    style.boxShadow,
    style.backdropFilter
  ]);
}

export function collectStyleVariantChecks(documentRef = globalThis.document, windowRef = globalThis.window, styleIds = STYLE_IDS) {
  const root = documentRef.documentElement;
  const previousStyle = root.getAttribute('data-look-style');
  const previousBlur = root.style.getPropertyValue('--look-glass-blur');
  const previousBlurPriority = root.style.getPropertyPriority('--look-glass-blur');
  const panel = documentRef.querySelector('.look-controls-card') ?? documentRef.querySelector('.panel');
  const choice = documentRef.querySelector('.look-choice');
  const preview = documentRef.querySelector('.look-preview-window');
  const button = documentRef.querySelector('.btn-primary');
  const signatures = {};

  try {
    root.style.removeProperty('--look-glass-blur');
    for (const id of styleIds) {
      root.setAttribute('data-look-style', id);
      signatures[id] = [panel, choice, preview, button].map((element) => styleSignature(element, windowRef)).join('|');
    }
  } finally {
    if (previousStyle === null) root.removeAttribute('data-look-style');
    else root.setAttribute('data-look-style', previousStyle);
    if (previousBlur) root.style.setProperty('--look-glass-blur', previousBlur, previousBlurPriority);
    else root.style.removeProperty('--look-glass-blur');
  }

  const uniqueCount = new Set(Object.values(signatures)).size;
  return { total: styleIds.length, uniqueCount, signatures, passed: styleIds.length === 14 && uniqueCount === styleIds.length };
}

export function runBrowserUiChecks({
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  styleIds = STYLE_IDS
} = {}) {
  return {
    viewport: collectResponsiveChecks(documentRef, windowRef),
    contrast: collectContrastChecks(documentRef, windowRef),
    reducedMotion: collectReducedMotionChecks(documentRef, windowRef),
    keyboardFocus: collectFocusCheck(documentRef, windowRef),
    lookStyles: collectStyleVariantChecks(documentRef, windowRef, styleIds)
  };
}
