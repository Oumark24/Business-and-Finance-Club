<script>
  import { onMount } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { STYLE_CATALOG } from '../features/look-studio/catalog.js';
  import { PREFERENCES_STORAGE_KEY } from '../features/look-studio/store.js';
  import { mountLookStudio } from '../features/look-studio/controller.js';

  let { hidden = true, currentPage } = $props();
  let activeTab = $state('style');
  let showAllStyles = $state(false);
  const featuredStyleIds = ['liquid-glass', 'minimalism', 'flat-design'];

  const tabs = ['style', 'color', 'details', 'saved'];
  const scopes = [
    ['overview', 'Overview'],
    ['cash-flow', 'Cash flow'],
    ['savings', 'Savings'],
    ['investing', 'Investing'],
    ['business', 'Business'],
    ['activity', 'Activity'],
    ['profile', 'Profile'],
    ['admin', 'Admin center'],
    ['look-studio', 'Look Studio']
  ];

  const starterPalettes = [
    { name: 'Midnight Gold', primary: '#e8c477', secondary: '#8bb4cf', accent: '#8ed0cb' },
    { name: 'Orchid', primary: '#ff6ec7', secondary: '#7c5cff', accent: '#3ef0c0' },
    { name: 'Deep Ocean', primary: '#4fa3ff', secondary: '#2e5f9e', accent: '#9be7d0' },
    { name: 'Amber Dusk', primary: '#ff8a5c', secondary: '#c4559e', accent: '#ffd166' },
    { name: 'Mint Study', primary: '#5ad0a5', secondary: '#3f7d8c', accent: '#d9f26f' },
    { name: 'Berry Night', primary: '#b46cff', secondary: '#5e4bd8', accent: '#ff9db8' },
    { name: 'Steel Focus', primary: '#9fb4c7', secondary: '#5c7185', accent: '#d5e2ec' },
    { name: 'Solar Flare', primary: '#ffd23f', secondary: '#ff7a45', accent: '#7ae0ff' }
  ];

  const WHEEL_SATURATION = 78;
  const WHEEL_LIGHTNESS = 58;
  let wheelHue = $state(38);
  let wheelDragging = $state(false);
  let undoText = $state('');
  let undoTimer = 0;
  let undoSnapshot = null;

  function showCustomization() {
    activeTab = 'style';
    document.getElementById('look-tab-style')?.focus();
  }

  function handleTabKeydown(event) {
    const current = tabs.indexOf(event.target?.dataset?.lookTab);
    if (current < 0) return;
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;

    event.preventDefault();
    activeTab = tabs[next];
    event.currentTarget.querySelector(`[data-look-tab="${tabs[next]}"]`)?.focus();
  }

  function hslToHex(hue, saturation, lightness) {
    const alpha = (saturation / 100) * Math.min(lightness / 100, 1 - lightness / 100);
    const channel = (n) => {
      const k = (n + hue / 30) % 12;
      const value = lightness / 100 - alpha * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * value).toString(16).padStart(2, '0');
    };
    return '#' + channel(0) + channel(8) + channel(4);
  }

  function wheelColor(saturation = WHEEL_SATURATION) {
    return hslToHex(wheelHue, saturation, WHEEL_LIGHTNESS);
  }

  function wheelKnobStyle() {
    const angle = (wheelHue * Math.PI) / 180;
    const x = 50 + Math.sin(angle) * 40;
    const y = 50 - Math.cos(angle) * 40;
    return 'left:' + x + '%;top:' + y + '%;background:' + hslToHex(wheelHue, WHEEL_SATURATION, WHEEL_LIGHTNESS);
  }

  function setSettingInput(id, value) {
    const input = document.getElementById(id);
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function applyWheel(hue, saturation = WHEEL_SATURATION) {
    wheelHue = Math.round(((hue % 360) + 360) % 360);
    setSettingInput('look-color-primary', hslToHex(wheelHue, saturation, WHEEL_LIGHTNESS));
    setSettingInput('look-color-secondary', hslToHex((wheelHue + 180) % 360, Math.max(24, saturation - 14), WHEEL_LIGHTNESS));
    setSettingInput('look-color-accent', hslToHex((wheelHue + 30) % 360, Math.max(24, saturation - 8), WHEEL_LIGHTNESS));
  }

  function applyPalette(palette) {
    setSettingInput('look-color-primary', palette.primary);
    setSettingInput('look-color-secondary', palette.secondary);
    setSettingInput('look-color-accent', palette.accent);
  }

  function pickFromEvent(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    const distance = Math.min(Math.hypot(x, y) / (rect.width / 2), 1);
    const hue = (Math.atan2(x, -y) * 180) / Math.PI;
    applyWheel((hue + 360) % 360, Math.round(30 + distance * 65));
  }

  function handleWheelPointerDown(event) {
    wheelDragging = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pickFromEvent(event);
  }

  function handleWheelPointerMove(event) {
    if (wheelDragging) pickFromEvent(event);
  }

  function handleWheelPointerUp() {
    wheelDragging = false;
  }

  function handleWheelKeydown(event) {
    const steps = { ArrowLeft: -6, ArrowDown: -6, ArrowRight: 6, ArrowUp: 6 };
    if (!(event.key in steps)) return;
    event.preventDefault();
    applyWheel(wheelHue + steps[event.key]);
  }

  function resetGroup(paths) {
    for (const path of paths) {
      document.querySelector('[data-look-reset-setting="' + path + '"]')?.click();
    }
  }

  function captureUndo(event) {
    const button = event.target?.closest?.('button[data-look-action="delete"], button[data-look-reset-all], button[data-look-reset-page]');
    if (!button) return;
    try {
      undoSnapshot = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    } catch {
      undoSnapshot = null;
      return;
    }
    setTimeout(() => {
      undoText = 'Change applied. You can undo it.';
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => {
        undoText = '';
      }, 8000);
    }, 0);
  }

  function undoLastChange() {
    if (undoSnapshot === null) return;
    try {
      window.localStorage.setItem(PREFERENCES_STORAGE_KEY, undoSnapshot);
    } catch {
      /* Keep the applied change if storage blocks the undo. */
    }
    undoText = '';
    window.location.reload();
  }

  function dismissUndo() {
    undoText = '';
    clearTimeout(undoTimer);
  }

  onMount(() => {
    if (currentPage) document.documentElement.dataset.currentPage = currentPage;
    document.addEventListener('click', captureUndo, true);
    const cleanupLookStudio = mountLookStudio({ root: document.documentElement });
    return () => {
      document.removeEventListener('click', captureUndo, true);
      cleanupLookStudio();
      clearTimeout(undoTimer);
    };
  });
</script>

<section class="portal-page look-studio-page" data-portal-page="look-studio" hidden={hidden} aria-labelledby="look-studio-title">
  <header class="look-studio-head page-heading">
    <div class="page-heading-copy">
      <p class="page-kicker">Appearance · saved on this device</p>
      <h1 id="look-studio-title" tabindex="-1">Look Studio</h1>
      <p>Pick a look. Changes apply instantly and stay on this device.</p>
    </div>
  </header>

  <div class="look-studio-grid">
    <section class="panel look-controls-card" aria-labelledby="look-controls-title">
      <div class="look-card-heading">
        <span class="look-heading-icon"><Icon name="Orbit" size={19} /></span>
        <div>
          <h2 id="look-controls-title">Appearance</h2>
          <p>Choose a quick look or customize every detail.</p>
        </div>
      </div>

      <section class="look-quick-section" aria-labelledby="look-quick-title">
        <div class="look-quick-heading">
          <h3 id="look-quick-title">Quick looks</h3>
          <span class="look-quick-actions">
            <button class="btn btn-secondary look-customize-button" type="button" onclick={showCustomization}>Customize</button>
            <button class="btn btn-secondary look-saved-shortcut" type="button" onclick={() => activeTab = 'saved'}>Saved looks</button>
          </span>
        </div>
        <div class="look-quick-grid" aria-label="Apply a quick look">
          <button class="look-quick-button" type="button" data-look-quick-look="default" aria-pressed="false">Default</button>
          <button class="look-quick-button" type="button" data-look-quick-look="light" aria-pressed="false">Light</button>
          <button class="look-quick-button" type="button" data-look-quick-look="high-contrast" aria-pressed="false">High contrast</button>
          <button class="look-quick-button" type="button" data-look-quick-look="minimal" aria-pressed="false">Minimal</button>
        </div>
      </section>

      <p class="look-message" id="look-message" role="status" aria-live="polite">Appearance settings are stored in this browser.</p>

      <div class="look-tabs" role="tablist" aria-label="Appearance settings" tabindex="-1" onkeydown={handleTabKeydown}>
        <button class="look-tab" id="look-tab-style" type="button" role="tab" data-look-tab="style" aria-controls="look-panel-style" aria-selected={activeTab === 'style'} tabindex={activeTab === 'style' ? 0 : -1} onclick={() => activeTab = 'style'}>Style</button>
        <button class="look-tab" id="look-tab-color" type="button" role="tab" data-look-tab="color" aria-controls="look-panel-color" aria-selected={activeTab === 'color'} tabindex={activeTab === 'color' ? 0 : -1} onclick={() => activeTab = 'color'}>Color</button>
        <button class="look-tab" id="look-tab-details" type="button" role="tab" data-look-tab="details" aria-controls="look-panel-details" aria-selected={activeTab === 'details'} tabindex={activeTab === 'details' ? 0 : -1} onclick={() => activeTab = 'details'}>Details</button>
        <button class="look-tab" id="look-tab-saved" type="button" role="tab" data-look-tab="saved" aria-controls="look-panel-saved" aria-selected={activeTab === 'saved'} tabindex={activeTab === 'saved' ? 0 : -1} onclick={() => activeTab = 'saved'}>Saved looks</button>
      </div>

      <details class="look-advanced">
        <summary>Advanced: customize per page</summary>
        <p class="look-advanced-note">Choose Everywhere for your default look, or a page to make an override. A dot marks pages with a saved override.</p>
        <label class="look-scope-field" for="look-scope">
          <span>Apply changes to</span>
          <select id="look-scope" class="control" data-look-scope value="global">
            <option value="global">Everywhere</option>
            {#each scopes as [value, label] (value)}
              <option value={value} data-look-page-scope-option={value}>{label}</option>
            {/each}
          </select>
        </label>
        <div class="look-reset-actions">
          <button class="btn btn-secondary" type="button" data-look-reset-page disabled>Reset this page to Everywhere</button>
          <button class="btn btn-secondary" type="button" data-look-reset-all>Reset all appearance</button>
        </div>
      </details>

      <div class="look-tab-panel" id="look-panel-style" role="tabpanel" aria-labelledby="look-tab-style" tabindex="0" hidden={activeTab !== 'style'}>
        <fieldset class="look-group">
          <legend>Visual style</legend>
          <div class="look-choice-grid">
            <button class="btn btn-secondary look-more-styles" type="button" onclick={() => (showAllStyles = !showAllStyles)}>{showAllStyles ? 'Show fewer styles' : 'More styles'}</button>
      {#each STYLE_CATALOG as style (style.id)}
              <button
                type="button"
                class="look-choice"
                class:look-choice-hidden={!showAllStyles && !featuredStyleIds.includes(style.id)}
                data-look-setting="style"
                data-look-value={style.id}
                aria-pressed={style.id === 'liquid-glass'}
                aria-label={'Select ' + style.name}
              >
                <span class="look-choice-swatch" data-look-swatch={style.id} aria-hidden="true"></span>
                <strong>{style.name}</strong>
              </button>
            {/each}
          </div>
          <div class="look-style-description">
            <p data-look-style-description aria-live="polite">Luminous glass with flowing color and depth.</p>
            <button class="look-control-reset" type="button" data-look-reset-setting="style" aria-label="Reset visual style" title="Reset visual style" hidden>Reset</button>
          </div>
        </fieldset>
      </div>

      <div class="look-tab-panel" id="look-panel-color" role="tabpanel" aria-labelledby="look-tab-color" tabindex="0" hidden={activeTab !== 'color'}>
        <section class="look-wheel-section" aria-labelledby="look-wheel-title">
          <h3 id="look-wheel-title">Color wheel</h3>
          <p class="look-wheel-hint">Pick one color and MH Orbs builds a matched palette instantly. Exact colors stay available below.</p>
          <div class="look-wheel-row">
            <div
              class="look-wheel"
              role="slider"
              tabindex="0"
              aria-label="Color wheel. Left and right arrow keys change the hue."
              aria-valuemin="0"
              aria-valuemax="360"
              aria-valuenow={wheelHue}
              aria-valuetext={'Hue ' + wheelHue + ' degrees'}
              onpointerdown={handleWheelPointerDown}
              onpointermove={handleWheelPointerMove}
              onpointerup={handleWheelPointerUp}
              onpointercancel={handleWheelPointerUp}
              onkeydown={handleWheelKeydown}
            >
              <span class="look-wheel-knob" style={wheelKnobStyle()} aria-hidden="true"></span>
            </div>
            <div class="look-wheel-result">
              <span class="look-wheel-swatch" style={'background:' + wheelColor()} aria-hidden="true"></span>
              <span>{wheelColor()}</span>
            </div>
          </div>
          <div class="look-palette-grid" aria-label="Starter palettes">
            {#each starterPalettes.slice(0, 5) as palette (palette.name)}
              <button class="look-palette-button" type="button" aria-label={'Apply the ' + palette.name + ' palette'} onclick={() => applyPalette(palette)}>
                <span class="look-palette-swatches" aria-hidden="true">
                  <span style={'background:' + palette.primary}></span>
                  <span style={'background:' + palette.secondary}></span>
                  <span style={'background:' + palette.accent}></span>
                </span>
                <span>{palette.name}</span>
              </button>
            {/each}
          </div>
        </section>

        <fieldset class="look-group">
          <legend>Color and lighting</legend>
          <div class="look-setting-grid">
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-mode">Color mode</label><button class="look-control-reset" type="button" data-look-reset-setting="mode" aria-label="Reset color mode" hidden>Reset</button></div>
              <select id="look-mode" class="control" data-look-setting="mode" value="dark">
                <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option>
              </select>
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-lighting">Lighting</label><button class="look-control-reset" type="button" data-look-reset-setting="lighting" aria-label="Reset lighting" hidden>Reset</button></div>
              <select id="look-lighting" class="control" data-look-setting="lighting" value="night">
                <option value="night">Night</option><option value="dusk">Dusk</option><option value="day">Day</option>
              </select>
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-art">Background art</label><button class="look-control-reset" type="button" data-look-reset-setting="art" aria-label="Reset background art" hidden>Reset</button></div>
              <select id="look-art" class="control" data-look-setting="art" value="aurora">
                <option value="none">None</option><option value="aurora">Aurora</option><option value="orbit">Orbit lines</option><option value="wash">Color wash</option>
              </select>
            </div>
          </div>
        </fieldset>

        <details class="look-advanced look-exact-colors">
          <summary>Exact colors (advanced)</summary>
          <div class="look-setting-grid">
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-color-primary">Primary color</label><button class="look-control-reset" type="button" data-look-reset-setting="colors.primary" aria-label="Reset primary color" hidden>Reset</button></div>
              <input id="look-color-primary" class="control color-control" type="color" data-look-setting="colors.primary" value="#e8c477" />
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-color-secondary">Secondary color</label><button class="look-control-reset" type="button" data-look-reset-setting="colors.secondary" aria-label="Reset secondary color" hidden>Reset</button></div>
              <input id="look-color-secondary" class="control color-control" type="color" data-look-setting="colors.secondary" value="#8bb4cf" />
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-color-accent">Accent color</label><button class="look-control-reset" type="button" data-look-reset-setting="colors.accent" aria-label="Reset accent color" hidden>Reset</button></div>
              <input id="look-color-accent" class="control color-control" type="color" data-look-setting="colors.accent" value="#8ed0cb" />
            </div>
          </div>
        </details>
      </div>

      <div class="look-tab-panel" id="look-panel-details" role="tabpanel" aria-labelledby="look-tab-details" tabindex="0" hidden={activeTab !== 'details'}>
        <details class="look-detail-group look-detail-card" aria-labelledby="look-detail-shape-title">
          <summary><h3 id="look-detail-shape-title">Shape</h3></summary>
          <div class="look-setting-grid">
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-radius">Corner radius</label><span class="look-control-tools"><output for="look-radius" data-look-output-for="radius" data-look-output-suffix=" px">16 px</output><button class="look-control-reset" type="button" data-look-reset-setting="radius" aria-label="Reset corner radius" hidden>Reset</button></span></div>
              <input id="look-radius" class="control" type="range" min="8" max="28" step="1" data-look-setting="radius" value="16" />
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-border">Border</label><button class="look-control-reset" type="button" data-look-reset-setting="border" aria-label="Reset border" hidden>Reset</button></div>
              <select id="look-border" class="control" data-look-setting="border" value="subtle">
                <option value="subtle">Subtle</option><option value="defined">Defined</option><option value="bold">Bold</option>
              </select>
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-shadow">Shadow</label><button class="look-control-reset" type="button" data-look-reset-setting="shadow" aria-label="Reset shadow" hidden>Reset</button></div>
              <select id="look-shadow" class="control" data-look-setting="shadow" value="soft">
                <option value="none">None</option><option value="soft">Soft</option><option value="lifted">Lifted</option>
              </select>
            </div>
          </div>
          <div class="look-card-footer">
            <button class="btn btn-secondary" type="button" onclick={() => resetGroup(['radius', 'border', 'shadow'])}>Reset this group</button>
          </div>
        </details>

        <details class="look-detail-group look-detail-card" aria-labelledby="look-detail-icons-title">
          <summary><h3 id="look-detail-icons-title">Icons</h3></summary>
          <div class="look-setting-grid">
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-icon-size">Icon size</label><span class="look-control-tools"><output for="look-icon-size" data-look-output-for="icons.size" data-look-output-suffix=" px">18 px</output><button class="look-control-reset" type="button" data-look-reset-setting="icons.size" aria-label="Reset icon size" hidden>Reset</button></span></div>
              <input id="look-icon-size" class="control" type="range" min="14" max="28" step="1" data-look-setting="icons.size" value="18" />
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-icon-stroke">Icon stroke</label><span class="look-control-tools"><output for="look-icon-stroke" data-look-output-for="icons.strokeWidth" data-look-output-suffix=" px">1.8 px</output><button class="look-control-reset" type="button" data-look-reset-setting="icons.strokeWidth" aria-label="Reset icon stroke" hidden>Reset</button></span></div>
              <input id="look-icon-stroke" class="control" type="range" min="1" max="2.5" step="0.1" data-look-setting="icons.strokeWidth" value="1.8" />
            </div>
          </div>
          <div class="look-card-footer">
            <button class="btn btn-secondary" type="button" onclick={() => resetGroup(['icons.size', 'icons.strokeWidth'])}>Reset this group</button>
          </div>
        </details>

        <details class="look-detail-group look-detail-card look-detail-comfort" aria-labelledby="look-detail-comfort-title">
          <summary><h3 id="look-detail-comfort-title">Comfort</h3></summary>
          <p class="look-comfort-note">Tune readability and motion to what feels comfortable.</p>
          <div class="look-setting-grid">
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-typography">Typography</label><button class="look-control-reset" type="button" data-look-reset-setting="typography" aria-label="Reset typography" hidden>Reset</button></div>
              <select id="look-typography" class="control" data-look-setting="typography" value="dm-sans">
                <option value="dm-sans">DM Sans</option><option value="system">System sans</option>
              </select>
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-density">Content density</label><button class="look-control-reset" type="button" data-look-reset-setting="density" aria-label="Reset content density" hidden>Reset</button></div>
              <select id="look-density" class="control" data-look-setting="density" value="comfortable">
                <option value="compact">Compact</option><option value="comfortable">Comfortable</option><option value="spacious">Spacious</option>
              </select>
            </div>
            <div class="look-control-item">
              <div class="look-control-label-row"><label for="look-motion">Motion</label><button class="look-control-reset" type="button" data-look-reset-setting="motion" aria-label="Reset motion" hidden>Reset</button></div>
              <select id="look-motion" class="control" data-look-setting="motion" value="standard">
                <option value="reduced">Reduced</option><option value="standard">Standard</option><option value="expressive">Expressive</option>
              </select>
            </div>
          </div>
          <div class="look-card-footer">
            <button class="btn btn-secondary" type="button" onclick={() => resetGroup(['typography', 'density', 'motion'])}>Reset this group</button>
          </div>
        </details>
      </div>

      <div class="look-tab-panel" id="look-panel-saved" role="tabpanel" aria-labelledby="look-tab-saved" tabindex="0" hidden={activeTab !== 'saved'}>
        <div class="look-saved-heading">
          <h3>Saved looks</h3>
          <p>Named looks stay on this device. They are not uploaded to your account.</p>
        </div>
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
    </section>

    <aside class="look-preview-column" aria-label="Live appearance preview">
      <section class="panel look-preview-card" aria-labelledby="look-preview-title">
        <div class="look-preview-copy">
          <h2 id="look-preview-title">Preview</h2>
          <p>Updates as you choose a look.</p>
        </div>
        <div id="look-preview-canvas" class="look-preview-art look-preview-canvas" data-look-preview-canvas aria-label="Appearance preview">
          <div class="look-preview-window">
            <div class="look-preview-window-top">
              <span class="look-preview-orb"><Icon name="Orbit" size={16} /></span>
              <span data-look-preview-style>Liquid Glass</span>
            </div>
            <h3>MH Orbs</h3>
            <p data-look-preview-mode>Dark mode</p>
            <div class="look-preview-shapes" aria-hidden="true"><span></span><span></span><span></span></div>
          </div>
        </div>
      </section>
    </aside>
  </div>

  <div class="look-undo-toast" id="look-undo-toast" role="status" aria-live="polite" hidden={!undoText}>
    <span>{undoText}</span>
    <button class="btn btn-secondary" type="button" onclick={undoLastChange}>Undo</button>
    <button class="look-undo-dismiss" type="button" aria-label="Dismiss undo message" onclick={dismissUndo}>Dismiss</button>
  </div>
</section>

<style>
  :global(.btn:active),
  :global(.nav-tab:active),
  :global(.mobile-nav-tab:active),
  :global(.look-choice:active),
  :global(.look-quick-button:active),
  :global(.look-tab:active),
  :global(.shared-scenario-option:active) {
    transform: scale(0.97);
  }

  :global(.portal-page:not([hidden])) {
    animation: mh-page-in var(--duration-standard, 180ms) var(--ease-standard, ease) both;
  }

  :global(html[data-look-motion='expressive'] .portal-page:not([hidden])) {
    animation-duration: 260ms;
  }

  :global(html[data-look-motion='reduced'] .portal-page:not([hidden])) {
    animation: none;
  }

  :global(.form-message:not(:empty)),
  :global(.look-message) {
    animation: mh-fade-in var(--duration-standard, 180ms) ease both;
  }

  :global(html[data-look-motion='reduced'] .form-message:not(:empty)),
  :global(html[data-look-motion='reduced'] .look-message) {
    animation: none;
  }

  :global(.portal-page .btn-primary) {
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.22);
  }

  :global(#overview-page .overview-section-nav) {
    position: sticky;
    top: calc(80px + var(--safe-area-top)); /* 72px topbar min + 1px border + 7px gap */
    z-index: 5;
    backdrop-filter: blur(8px);
  }

  @media (max-width: 760px) {
    :global(#overview-page .overview-section-nav) {
      top: calc(74px + var(--safe-area-top)); /* 66px topbar min + 1px border + 7px gap */
    }
  }

  :global(html[data-look-density='compact'] #overview-page) {
    display: grid;
    gap: 14px;
    align-items: start;
  }

  :global(html[data-look-density='compact'] .grid.balance-grid) {
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  }

  :global(.first-run-hint) {
    border-color: var(--look-color-accent, #8ed0cb);
  }

  :global(.first-run-hint .btn) {
    margin-left: 10px;
  }

  @keyframes mh-page-in {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: none; }
  }

  @keyframes mh-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.portal-page:not([hidden])),
    :global(.form-message:not(:empty)),
    :global(.look-message) {
      animation: none;
    }
    :global(.btn:active),
    :global(.nav-tab:active),
    :global(.mobile-nav-tab:active),
    :global(.look-choice:active),
    :global(.look-quick-button:active),
    :global(.look-tab:active),
    :global(.shared-scenario-option:active) {
      transform: none;
    }
  }

  .look-quick-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .look-wheel-section { margin-bottom: 18px; }
  .look-wheel-section h3 { margin: 0 0 4px; }
  .look-wheel-hint { margin: 0 0 10px; color: var(--color-text-muted, inherit); font-size: 0.9rem; }
  .look-wheel-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .look-wheel {
    position: relative;
    width: 168px;
    aspect-ratio: 1 / 1;
    border-radius: 50%;
    background:
      radial-gradient(circle at center, rgb(255 255 255 / 0.95) 0%, rgb(255 255 255 / 0) 60%),
      conic-gradient(from 0deg, #f43f5e, #f97316, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #f43f5e);
    border: 1px solid rgb(255 255 255 / 0.2);
    cursor: crosshair;
    touch-action: none;
    flex: none;
  }
  .look-wheel:focus-visible { outline: 2px solid var(--look-color-primary, #e8c477); outline-offset: 3px; }
  .look-wheel-knob {
    position: absolute;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    border: 2px solid #fff;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.5);
    pointer-events: none;
  }
  .look-wheel-result { display: flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
  .look-wheel-swatch { width: 28px; height: 28px; border-radius: 8px; border: 1px solid rgb(0 0 0 / 0.25); display: inline-block; }
  .look-palette-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 10px; margin: 12px 0 0; }
  .look-palette-button {
    display: grid;
    gap: 8px;
    justify-items: start;
    padding: 10px 12px;
    border-radius: var(--look-radius, 16px);
    /* currentColor-based mixes keep the card affordance visible in the light
       look mode too, where raw white-alpha would disappear on the surface. */
    border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
    background: color-mix(in srgb, currentColor 5%, transparent);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    min-height: 44px;
  }
  .look-palette-button:hover { border-color: color-mix(in srgb, currentColor 32%, transparent); }
  .look-palette-swatches { display: flex; gap: 4px; }
  .look-palette-swatches span { width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgb(0 0 0 / 0.25); }
  .look-exact-colors { margin-top: 4px; }
  .look-detail-card {
    border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
    border-radius: var(--look-radius, 16px);
    padding: 4px 14px 14px;
    margin: 0 0 12px;
    background: color-mix(in srgb, currentColor 4%, transparent);
  }
  .look-detail-card > summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; font-weight: 600; }
  .look-card-footer { margin-top: 12px; display: flex; gap: 8px; flex-wrap: wrap; }
  .look-undo-toast {
    position: fixed;
    inset-inline: var(--safe-area-left) var(--safe-area-right);
    bottom: calc(84px + var(--safe-area-bottom));
    margin-inline: auto;
    width: max-content;
    max-width: min(calc(92vw - var(--safe-area-left) - var(--safe-area-right)), 480px);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px solid rgb(255 255 255 / 0.18);
    background: rgb(12 16 28 / 0.92);
    color: #fff;
    z-index: 60;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.4);
  }
  .look-undo-toast[hidden] { display: none; }
  .look-undo-dismiss { background: none; border: none; color: inherit; font: inherit; cursor: pointer; min-height: 44px; }
</style>
