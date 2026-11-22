<script>
  import { onMount, tick } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { STYLE_CATALOG } from '../features/look-studio/catalog.js';
  import { mountLookStudio } from '../features/look-studio/controller.js';

  let { hidden = true, currentPage } = $props();

  const scopes = [
    ['global', 'All pages without overrides'],
    ['overview', 'Overview'],
    ['savings', 'Savings'],
    ['investing', 'Investing'],
    ['business', 'Business'],
    ['activity', 'Activity'],
    ['profile', 'Profile'],
    ['admin', 'Admin center'],
    ['look-studio', 'Look Studio']
  ];

  // Quick looks drive the same controls the sections below expose, so the
  // controller stays the single owner of validation and persistence.
  const BASE_LOOK = Object.freeze({
    style: 'liquid-glass',
    mode: 'dark',
    lighting: 'night',
    'colors.primary': '#e8c477',
    'colors.secondary': '#8bb4cf',
    'colors.accent': '#8ed0cb',
    art: 'aurora',
    typography: 'dm-sans',
    border: 'subtle',
    shadow: 'soft',
    density: 'comfortable',
    radius: 16,
    'icons.size': 18,
    'icons.strokeWidth': 1.8,
    motion: 'standard'
  });

  const QUICK_LOOKS = [
    { id: 'default', name: 'Default', hint: 'Dark glass and gold', values: { ...BASE_LOOK } },
    {
      id: 'light',
      name: 'Light',
      hint: 'Clean and bright',
      values: {
        ...BASE_LOOK,
        style: 'minimalism',
        mode: 'light',
        lighting: 'day',
        'colors.primary': '#80580a',
        'colors.secondary': '#315b9b',
        'colors.accent': '#0f766e',
        art: 'none',
        radius: 12
      }
    },
    {
      id: 'contrast',
      name: 'High contrast',
      hint: 'Bold edges, no effects',
      values: {
        ...BASE_LOOK,
        style: 'flat-design',
        typography: 'system',
        'colors.primary': '#ffd666',
        'colors.secondary': '#8fc7ff',
        'colors.accent': '#6ee7c8',
        art: 'none',
        border: 'bold',
        shadow: 'none',
        radius: 10,
        'icons.size': 20,
        'icons.strokeWidth': 2
      }
    },
    {
      id: 'calm',
      name: 'Calm',
      hint: 'Quiet, no animation',
      values: {
        ...BASE_LOOK,
        style: 'minimalism',
        'colors.primary': '#d8c28f',
        'colors.secondary': '#8fb0c4',
        'colors.accent': '#8fc4be',
        art: 'none',
        shadow: 'none',
        density: 'spacious',
        motion: 'reduced',
        radius: 12
      }
    }
  ];

  let open = $state('style');
  let snap = $state({
    style: 'liquid-glass',
    mode: 'dark',
    lighting: 'night',
    radius: '16',
    density: 'comfortable',
    motion: 'standard',
    iconSize: '18',
    iconStroke: '1.8',
    scope: 'global',
    quick: 'default'
  });

  const cap = (value) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : '');
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

  const styleName = $derived(STYLE_CATALOG.find((style) => style.id === snap.style)?.name ?? 'Liquid Glass');
  const styleDescription = $derived(STYLE_CATALOG.find((style) => style.id === snap.style)?.description ?? '');
  const scopeLabel = $derived(snap.scope === 'global'
    ? 'All pages'
    : (scopes.find(([value]) => value === snap.scope)?.[1] ?? 'One page'));

  function field(path) {
    return document.documentElement
      .querySelector(`input[data-look-setting="${path}"], select[data-look-setting="${path}"]`)?.value;
  }

  // Reads the controls the controller has already synced, so this panel never
  // keeps its own copy of the saved preferences.
  function readSnapshot() {
    const style = document.documentElement
      .querySelector('button[data-look-setting="style"][aria-pressed="true"]')?.dataset.lookValue ?? snap.style;
    const quick = QUICK_LOOKS.find((look) => Object.entries(look.values)
      .every(([path, value]) => same(path === 'style' ? style : field(path), value)))?.id ?? '';
    snap = {
      style,
      mode: field('mode') ?? snap.mode,
      lighting: field('lighting') ?? snap.lighting,
      radius: field('radius') ?? snap.radius,
      density: field('density') ?? snap.density,
      motion: field('motion') ?? snap.motion,
      iconSize: field('icons.size') ?? snap.iconSize,
      iconStroke: field('icons.strokeWidth') ?? snap.iconStroke,
      scope: document.documentElement.querySelector('[data-look-scope]')?.value ?? 'global',
      quick
    };
  }

  function setScope(value) {
    const control = document.documentElement.querySelector('[data-look-scope]');
    if (!control) return;
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function applyQuick(look) {
    const root = document.documentElement;
    if (snap.scope !== 'global') setScope('global');
    for (const [path, value] of Object.entries(look.values)) {
      if (path === 'style') {
        root.querySelector(`button[data-look-setting="style"][data-look-value="${value}"]`)?.click();
        continue;
      }
      const control = root.querySelector(`input[data-look-setting="${path}"], select[data-look-setting="${path}"]`);
      if (!control) continue;
      control.value = String(value);
      control.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const message = document.getElementById('look-message');
    if (message) {
      message.textContent = `${look.name} look applied.`;
      message.className = 'look-message success';
    }
    readSnapshot();
  }

  async function toggle(id) {
    open = open === id ? '' : id;
    if (!open) return;
    await tick();
    document.getElementById(`look-acc-${id}-btn`)?.scrollIntoView({ block: 'nearest' });
  }

  onMount(() => {
    if (currentPage) document.documentElement.dataset.currentPage = currentPage;
    const unmountLookStudio = mountLookStudio({ root: document.documentElement });

    // Window listeners run after the controller's document-level handlers,
    // so the controls are already up to date when we read them.
    const onInteract = (event) => {
      if (event.target?.closest?.('.look-studio-page')) readSnapshot();
    };
    window.addEventListener('click', onInteract);
    window.addEventListener('change', onInteract);
    window.addEventListener('input', onInteract);
    readSnapshot();

    return () => {
      window.removeEventListener('click', onInteract);
      window.removeEventListener('change', onInteract);
      window.removeEventListener('input', onInteract);
      unmountLookStudio?.();
    };
  });
</script>

{#snippet sectionHead(id, title, meta)}
  <h3 class="look-acc-heading">
    <button
      type="button"
      class="look-acc-btn"
      id={`look-acc-${id}-btn`}
      aria-expanded={open === id}
      aria-controls={`look-acc-${id}`}
      onclick={() => toggle(id)}
    >
      <span class="look-acc-title">{title}</span>
      <span class="look-acc-meta">{meta}</span>
      <span class="look-acc-chevron" aria-hidden="true"></span>
    </button>
  </h3>
{/snippet}

<section class="portal-page look-studio-page" data-portal-page="look-studio" hidden={hidden} aria-labelledby="look-studio-title">
  <header class="look-studio-head">
    <h1 id="look-studio-title" tabindex="-1">Look Studio</h1>
    <p>Pick a look and watch the preview change. Settings stay in this browser and never touch account or financial data.</p>
  </header>

  <div class="look-studio-grid">
    <section class="panel look-controls-card" aria-labelledby="look-controls-title">
      <div class="look-card-heading">
        <span class="look-heading-icon"><Icon name="Orbit" size={19} /></span>
        <div>
          <h2 id="look-controls-title">Appearance</h2>
          <p>Start with a quick look, then fine-tune any section below.</p>
        </div>
      </div>

      <p class="look-message" id="look-message" role="status" aria-live="polite">Settings are saved in this browser only.</p>

      <div class="look-quick" role="group" aria-labelledby="look-quick-title">
        <h3 class="look-section-label" id="look-quick-title">Quick looks</h3>
        <div class="look-quick-grid">
          {#each QUICK_LOOKS as look (look.id)}
            <button
              type="button"
              class="look-quick-btn"
              aria-pressed={snap.quick === look.id}
              onclick={() => applyQuick(look)}
            >
              <span
                class="look-quick-swatch"
                style:--sw-a={look.values['colors.primary']}
                style:--sw-b={look.values['colors.secondary']}
                aria-hidden="true"
              ></span>
              <span class="look-quick-copy">
                <strong>{look.name}</strong>
                <small>{look.hint}</small>
              </span>
            </button>
          {/each}
        </div>
      </div>

      {#if snap.scope !== 'global'}
        <div class="look-scope-banner">
          <span>Editing <strong>{scopeLabel}</strong> only.</span>
          <button class="btn btn-secondary" type="button" onclick={() => setScope('global')}>Edit all pages</button>
        </div>
      {/if}

      <div class="look-acc">
        <div class="look-acc-item">
          {@render sectionHead('style', 'Style', styleName)}
          <div class="look-acc-panel" id="look-acc-style" role="region" aria-labelledby="look-acc-style-btn" hidden={open !== 'style'}>
            <div class="look-choice-grid" role="group" aria-label="Visual style">
              {#each STYLE_CATALOG as style (style.id)}
                <button
                  type="button"
                  class="look-choice"
                  data-look-setting="style"
                  data-look-value={style.id}
                  aria-pressed={style.id === 'liquid-glass'}
                  aria-label={`Select ${style.name}`}
                >
                  <span class="look-choice-copy">
                    <strong>{style.name}</strong>
                  </span>
                </button>
              {/each}
            </div>
            <p class="look-style-desc"><strong>{styleName}</strong> · {styleDescription}</p>
          </div>
        </div>

        <div class="look-acc-item">
          {@render sectionHead('color', 'Color and lighting', `${cap(snap.mode)} · ${cap(snap.lighting)}`)}
          <div class="look-acc-panel" id="look-acc-color" role="region" aria-labelledby="look-acc-color-btn" hidden={open !== 'color'}>
            <div class="look-setting-grid">
              <label class="field">Primary color
                <input class="control color-control" type="color" data-look-setting="colors.primary" value="#e8c477" />
              </label>
              <label class="field">Secondary color
                <input class="control color-control" type="color" data-look-setting="colors.secondary" value="#8bb4cf" />
              </label>
              <label class="field">Accent color
                <input class="control color-control" type="color" data-look-setting="colors.accent" value="#8ed0cb" />
              </label>
              <label class="field">Color mode
                <select class="control" data-look-setting="mode" value="dark">
                  <option value="system">System</option>
                  <option value="dark">Dark</option>
                  <option value="light">Light</option>
                </select>
              </label>
              <label class="field">Lighting
                <select class="control" data-look-setting="lighting" value="night">
                  <option value="night">Night</option>
                  <option value="dusk">Dusk</option>
                  <option value="day">Day</option>
                </select>
              </label>
              <label class="field">Background art
                <select class="control" data-look-setting="art" value="aurora">
                  <option value="none">None</option>
                  <option value="aurora">Aurora</option>
                  <option value="orbit">Orbit lines</option>
                  <option value="wash">Color wash</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <div class="look-acc-item">
          {@render sectionHead('shape', 'Shape and icons', `Radius ${snap.radius}px`)}
          <div class="look-acc-panel" id="look-acc-shape" role="region" aria-labelledby="look-acc-shape-btn" hidden={open !== 'shape'}>
            <div class="look-setting-grid">
              <label class="field">
                <span class="look-field-head">Corner radius <span class="look-value" aria-hidden="true">{snap.radius}px</span></span>
                <input class="control" type="range" min="8" max="28" step="1" data-look-setting="radius" value="16" />
              </label>
              <label class="field">Border
                <select class="control" data-look-setting="border" value="subtle">
                  <option value="subtle">Subtle</option>
                  <option value="defined">Defined</option>
                  <option value="bold">Bold</option>
                </select>
              </label>
              <label class="field">Shadow
                <select class="control" data-look-setting="shadow" value="soft">
                  <option value="none">None</option>
                  <option value="soft">Soft</option>
                  <option value="lifted">Lifted</option>
                </select>
              </label>
              <label class="field">
                <span class="look-field-head">Icon size <span class="look-value" aria-hidden="true">{snap.iconSize}px</span></span>
                <input class="control" type="range" min="14" max="28" step="1" data-look-setting="icons.size" value="18" />
              </label>
              <label class="field">
                <span class="look-field-head">Icon stroke <span class="look-value" aria-hidden="true">{snap.iconStroke}</span></span>
                <input class="control" type="range" min="1" max="2.5" step="0.1" data-look-setting="icons.strokeWidth" value="1.8" />
              </label>
            </div>
            <p class="look-hint">Sliders apply when you let go.</p>
          </div>
        </div>

        <div class="look-acc-item">
          {@render sectionHead('comfort', 'Text and comfort', `${cap(snap.density)} · ${cap(snap.motion)} motion`)}
          <div class="look-acc-panel" id="look-acc-comfort" role="region" aria-labelledby="look-acc-comfort-btn" hidden={open !== 'comfort'}>
            <div class="look-setting-grid">
              <label class="field">Typography
                <select class="control" data-look-setting="typography" value="dm-sans">
                  <option value="dm-sans">DM Sans</option>
                  <option value="system">System sans</option>
                </select>
              </label>
              <label class="field">Content density
                <select class="control" data-look-setting="density" value="comfortable">
                  <option value="compact">Compact</option>
                  <option value="comfortable">Comfortable</option>
                  <option value="spacious">Spacious</option>
                </select>
              </label>
              <label class="field">Motion
                <select class="control" data-look-setting="motion" value="standard">
                  <option value="reduced">Reduced</option>
                  <option value="standard">Standard</option>
                  <option value="expressive">Expressive</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <div class="look-acc-item">
          {@render sectionHead('saved', 'Saved looks', 'Keep your favorites')}
          <div class="look-acc-panel" id="look-acc-saved" role="region" aria-labelledby="look-acc-saved-btn" hidden={open !== 'saved'}>
            <p class="look-hint">Named looks stay on this device. They are not uploaded to an account.</p>
            <form class="look-save-form" id="look-save-form">
              <label class="field" for="look-name">Name this look
                <input class="control" id="look-name" name="look-name" maxlength="36" autocomplete="off" placeholder="A name you will recognize" />
              </label>
              <button class="btn btn-primary" type="submit">Save look</button>
            </form>
            <ul class="look-gallery-list" id="look-gallery-list" aria-label="Saved looks">
              <li class="look-gallery-empty">No saved looks yet. Save your current settings above to add one.</li>
            </ul>
          </div>
        </div>

        <div class="look-acc-item">
          {@render sectionHead('page', 'Per-page look', snap.scope === 'global' ? 'All pages' : scopeLabel)}
          <div class="look-acc-panel" id="look-acc-page" role="region" aria-labelledby="look-acc-page-btn" hidden={open !== 'page'}>
            <p class="look-hint">Give one page its own look. It overrides the look you set for all pages until you reset it.</p>
            <label class="field" for="look-scope">
              <span>Apply changes to</span>
              <select id="look-scope" class="control" data-look-scope>
                {#each scopes as [value, label] (value)}
                  <option {value}>{label}</option>
                {/each}
              </select>
            </label>
            <div class="look-reset-actions">
              <button class="btn btn-secondary" type="button" data-look-reset-page disabled>Reset this page</button>
            </div>
          </div>
        </div>
      </div>

      <div class="look-reset-actions">
        <button class="btn btn-secondary" type="button" data-look-reset-all>Reset appearance</button>
      </div>
    </section>

    <div class="look-preview-column">
      <section class="panel look-preview-card" aria-labelledby="look-preview-title">
        <h2 id="look-preview-title">Preview</h2>
        <p>A sample of the selected look. No financial information is shown.</p>
        <div id="look-preview-canvas" class="look-preview-art look-preview-canvas" data-look-preview-canvas aria-label="Appearance preview">
          <div class="look-preview-window">
            <div class="look-preview-window-top">
              <span class="look-preview-orb"><Icon name="Orbit" size={16} /></span>
              <span data-look-preview-style>Liquid Glass</span>
            </div>
            <h3>MH Orbs</h3>
            <p data-look-preview-mode>System mode</p>
            <div class="look-preview-sample" aria-hidden="true">
              <span class="look-preview-balance">◈1,500.00</span>
              <span class="btn btn-primary look-preview-fake">Primary</span>
            </div>
            <div class="look-preview-shapes" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</section>
