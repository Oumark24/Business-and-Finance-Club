<script>
  import { onMount } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { STYLE_CATALOG } from '../features/look-studio/catalog.js';
  import { mountLookStudio } from '../features/look-studio/controller.js';

  let { hidden = true, currentPage } = $props();
  let activeTab = $state('style');

  const tabs = ['style', 'color', 'details', 'saved'];
  const scopes = [
    ['overview', 'Overview'],
    ['savings', 'Savings'],
    ['investing', 'Investing'],
    ['business', 'Business'],
    ['activity', 'Activity'],
    ['profile', 'Profile'],
    ['admin', 'Admin center'],
    ['look-studio', 'Look Studio']
  ];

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

  onMount(() => {
    if (currentPage) document.documentElement.dataset.currentPage = currentPage;
    return mountLookStudio({ root: document.documentElement });
  });
</script>

<section class="portal-page look-studio-page" data-portal-page="look-studio" hidden={hidden} aria-labelledby="look-studio-title">
  <header class="look-studio-head">
    <h1 id="look-studio-title" tabindex="-1">Look Studio</h1>
    <p>Pick a look. Changes apply instantly and stay on this device.</p>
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
          <button class="btn btn-secondary look-customize-button" type="button" onclick={showCustomization}>Customize</button>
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
            {#each STYLE_CATALOG as style (style.id)}
              <button
                type="button"
                class="look-choice"
                data-look-setting="style"
                data-look-value={style.id}
                aria-pressed={style.id === 'liquid-glass'}
                aria-label={`Select ${style.name}`}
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
        <fieldset class="look-group">
          <legend>Color and lighting</legend>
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
      </div>

      <div class="look-tab-panel" id="look-panel-details" role="tabpanel" aria-labelledby="look-tab-details" tabindex="0" hidden={activeTab !== 'details'}>
        <section class="look-detail-group" aria-labelledby="look-detail-shape-title">
          <h3 id="look-detail-shape-title">Shape</h3>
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
        </section>

        <section class="look-detail-group" aria-labelledby="look-detail-icons-title">
          <h3 id="look-detail-icons-title">Icons</h3>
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
        </section>

        <section class="look-detail-group look-detail-comfort" aria-labelledby="look-detail-comfort-title">
          <h3 id="look-detail-comfort-title">Comfort</h3>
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
        </section>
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
</section>
