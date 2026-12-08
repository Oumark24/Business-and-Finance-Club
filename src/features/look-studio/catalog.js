const styles = [
  { id: 'minimalism', name: 'Minimalism', description: 'Quiet surfaces and clear hierarchy.' },
  { id: 'flat-design', name: 'Flat Design', description: 'Crisp shapes with direct color.' },
  { id: 'material-design', name: 'Material Design', description: 'Layered surfaces with clear elevation.' },
  { id: 'fluent-design', name: 'Fluent Design', description: 'Soft depth, light, and translucent layers.' },
  { id: 'glassmorphism', name: 'Glassmorphism', description: 'Translucent panels with restrained blur.' },
  { id: 'liquid-glass', name: 'Liquid Glass', description: 'Luminous glass with flowing color and depth.' },
  { id: 'neumorphism', name: 'Neumorphism', description: 'Softly raised forms on a shared surface.' },
  { id: 'claymorphism', name: 'Claymorphism', description: 'Rounded, tactile forms with soft volume.' },
  { id: 'neo-brutalism', name: 'Neo-Brutalism', description: 'Bold outlines and confident blocks.' },
  { id: 'cyberpunk', name: 'Night Circuit', description: 'High-contrast color with a futuristic edge.' },
  { id: 'y2k-retro-futurism', name: 'Retro Chrome', description: 'Playful chrome-era forms and bright accents.' },
  { id: 'bento-grid', name: 'Bento Grid', description: 'Modular panels arranged for quick scanning.' },
  { id: 'aurora-ui', name: 'Aurora UI', description: 'Soft bands of shifting, atmospheric color.' },
  { id: 'isometric-soft-3d', name: 'Isometric / Soft 3D', description: 'Gentle depth with geometric perspective.' }
];

export const STYLE_CATALOG = Object.freeze(styles.map((style) => Object.freeze(style)));
export const STYLE_IDS = Object.freeze(STYLE_CATALOG.map(({ id }) => id));
export const DEFAULT_STYLE_ID = 'minimalism';

export const PAGE_IDS = Object.freeze([
  'overview',
  'cash-flow',
  'savings',
  'investing',
  'business',
  'activity',
  'profile',
  'admin',
  'look-studio'
]);
