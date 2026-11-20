import { resolvePagePreferences } from './store.js';

const COLOR_PROPERTIES = Object.freeze({
  primary: ['--look-color-primary', '--look-color-on-primary'],
  secondary: ['--look-color-secondary', '--look-color-on-secondary'],
  accent: ['--look-color-accent', '--look-color-on-accent']
});

const SHADOW_VALUES = Object.freeze({
  none: 'none',
  soft: '0 10px 28px rgba(4, 12, 24, 0.2)',
  lifted: '0 16px 36px rgba(4, 12, 24, 0.26)'
});

const BORDER_VALUES = Object.freeze({ subtle: '1px', defined: '1.5px', bold: '2px' });
const DENSITY_VALUES = Object.freeze({ compact: '0.9', comfortable: '1', spacious: '1.12' });
const MOTION_VALUES = Object.freeze({ reduced: '0ms', standard: '180ms', expressive: '260ms' });
const FONT_VALUES = Object.freeze({
  'dm-sans': '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  system: 'ui-sans-serif, system-ui, sans-serif'
});
const BLUR_BY_STYLE = Object.freeze({
  'liquid-glass': '18px',
  glassmorphism: '14px',
  'fluent-design': '10px',
  claymorphism: '6px'
});

function linearChannel(value) {
  const channel = Number.parseInt(value, 16) / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const values = hex.slice(1).match(/.{2}/g);
  if (!values || values.length !== 3) return 0;
  const [red, green, blue] = values.map(linearChannel);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function readableForeground(background) {
  const dark = '#101827';
  const light = '#ffffff';
  return contrastRatio(background, dark) >= contrastRatio(background, light) ? dark : light;
}

export function applyPreferences(root, preferences, pageId = 'overview') {
  if (!root?.style || typeof root.style.setProperty !== 'function' || !root.dataset) return null;
  const settings = resolvePagePreferences(preferences, pageId);

  for (const [name, [backgroundProperty, foregroundProperty]] of Object.entries(COLOR_PROPERTIES)) {
    const background = settings.colors[name];
    root.style.setProperty(backgroundProperty, background);
    root.style.setProperty(foregroundProperty, readableForeground(background));
  }

  root.style.setProperty('--look-radius', `${settings.radius}px`);
  root.style.setProperty('--look-border-width', BORDER_VALUES[settings.border]);
  root.style.setProperty('--look-shadow', SHADOW_VALUES[settings.shadow]);
  root.style.setProperty('--look-density-scale', DENSITY_VALUES[settings.density]);
  root.style.setProperty('--look-motion-duration', MOTION_VALUES[settings.motion]);
  root.style.setProperty('--look-icon-size', `${settings.icons.size}px`);
  root.style.setProperty('--look-icon-stroke', String(settings.icons.strokeWidth));
  root.style.setProperty('--look-font-family', FONT_VALUES[settings.typography]);
  root.style.setProperty('--look-glass-blur', BLUR_BY_STYLE[settings.style] ?? '0px');

  root.dataset.lookStyle = settings.style;
  root.dataset.lookMode = settings.mode;
  root.dataset.lookLighting = settings.lighting;
  root.dataset.lookArt = settings.art;
  root.dataset.lookTypography = settings.typography;
  root.dataset.lookDensity = settings.density;
  root.dataset.lookBorder = settings.border;
  root.dataset.lookShadow = settings.shadow;
  root.dataset.lookMotion = settings.motion;
  root.dataset.lookPage = String(pageId || 'overview');

  const initialResolvedMode = settings.mode === 'system'
    ? (root.dataset.lookResolvedMode === 'light' ? 'light' : 'dark')
    : settings.mode;
  root.dataset.lookResolvedMode = initialResolvedMode;
  root.dataset.lookLight = initialResolvedMode === 'dark' ? 'night' : 'day';

  return settings;
}
