<script>
  import { onMount } from 'svelte';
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

  onMount(() => {
    if (currentPage) document.documentElement.dataset.currentPage = currentPage;
    return mountLookStudio({ root: document.documentElement });
  });
</script>

<section class="portal-page look-studio-page" data-portal-page="look-studio" hidden={hidden} aria-labelledby="look-studio-title">
  <header class="look-studio-head">
    <h1 id="look-studio-title" tabindex="-1">Look Studio</h1>
    <p>Shape the look of MH Orbs. Your appearance settings are saved in this browser and do not change account or financial data.</p>
  </header>

  <div class="look-studio-grid">
    <section class="panel look-controls-card" aria-labelledby="look-controls-title">
      <div class="look-card-heading">
        <span class="look-heading-icon"><Icon name="Orbit" size={19} /></span>
        <div>
          <h2 id="look-controls-title">Appearance</h2>
          <p>Choose a style and tune the details.</p>
        </div>
      </div>

      <label class="field" for="look-scope">
        <span>Apply changes to</span>
        <select id="look-scope" class="control" data-look-scope>
          {#each scopes as [value, label] (value)}
            <option {value}>{label}</option>
          {/each}
        </select>
      </label>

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
              <span class="look-choice-copy">
                <strong>{style.name}</strong>
                <small>{style.description}</small>
              </span>
            </button>
          {/each}
        </div>
      </fieldset>

      <fieldset class="look-group">
        <legend>Color and lighting</legend>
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
      </fieldset>

      <fieldset class="look-group">
        <legend>Details</legend>
        <div class="look-setting-grid">
          <label class="field">Typography
            <select class="control" data-look-setting="typography" value="dm-sans">
              <option value="dm-sans">DM Sans</option>
              <option value="system">System sans</option>
            </select>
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
          <label class="field">Content density
            <select class="control" data-look-setting="density" value="comfortable">
              <option value="compact">Compact</option>
              <option value="comfortable">Comfortable</option>
              <option value="spacious">Spacious</option>
            </select>
          </label>
          <label class="field">Corner radius
            <input class="control" type="range" min="8" max="28" step="1" data-look-setting="radius" value="16" />
          </label>
          <label class="field">Icon size
            <input class="control" type="range" min="14" max="28" step="1" data-look-setting="icons.size" value="18" />
          </label>
          <label class="field">Icon stroke
            <input class="control" type="range" min="1" max="2.5" step="0.1" data-look-setting="icons.strokeWidth" value="1.8" />
          </label>
          <label class="field">Motion
            <select class="control" data-look-setting="motion" value="standard">
              <option value="reduced">Reduced</option>
              <option value="standard">Standard</option>
              <option value="expressive">Expressive</option>
            </select>
          </label>
        </div>
      </fieldset>

      <div class="look-save-actions look-reset-actions">
        <button class="btn btn-secondary" type="button" data-look-reset-page disabled>Reset this page</button>
        <button class="btn btn-secondary" type="button" data-look-reset-all>Reset appearance</button>
      </div>
    </section>

    <div class="look-preview-column">
      <section class="panel look-preview-card" aria-labelledby="look-preview-title">
        <h2 id="look-preview-title">Preview</h2>
        <p>See the selected surface style without financial information.</p>
        <div id="look-preview-canvas" class="look-preview-art look-preview-canvas" data-look-preview-canvas aria-label="Appearance preview">
          <div class="look-preview-window">
            <div class="look-preview-window-top">
              <span class="look-preview-orb"><Icon name="Orbit" size={16} /></span>
              <span data-look-preview-style>Liquid Glass</span>
            </div>
            <h3>MH Orbs</h3>
            <p data-look-preview-mode>System mode</p>
            <div class="look-preview-shapes" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          </div>
        </div>
      </section>

      <section class="panel look-gallery-card" aria-labelledby="look-gallery-title">
        <h2 id="look-gallery-title">Saved looks</h2>
        <p>Named looks stay on this device. They are not uploaded to your account.</p>
        <form class="look-save-form" id="look-save-form">
          <label class="field" for="look-name">Name this look
            <input class="control" id="look-name" name="look-name" maxlength="36" autocomplete="off" placeholder="A name you will recognize" />
          </label>
          <button class="btn btn-primary" type="submit">Save look</button>
        </form>
        <p class="look-message" id="look-message" role="status" aria-live="polite">Appearance settings are stored in this browser.</p>
        <ul class="look-gallery-list" id="look-gallery-list" aria-label="Saved looks">
          <li class="look-gallery-empty">No saved looks yet. Save your current settings above to add one.</li>
        </ul>
      </section>
    </div>
  </div>
</section>

<style>
  .look-setting-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .color-control { min-height: 44px; padding: 4px 7px; }
  .look-choice-copy { min-width: 0; }
  .look-choice-copy strong { display: block; overflow-wrap: anywhere; }
  .look-reset-actions { flex-wrap: wrap; justify-content: flex-start; }
  .look-gallery-card :global(.look-gallery-list) { margin: 12px 0 0; padding: 0; list-style: none; }
  .look-gallery-card :global(.look-gallery-actions .btn) { min-height: 44px; }
  .look-preview-shapes { display: grid; grid-template-columns: 1.25fr .75fr; gap: 9px; margin-top: 16px; }
  .look-preview-shapes span { min-height: 34px; border: 1px solid var(--line); border-radius: 9px; background: color-mix(in srgb, var(--look-color-primary, var(--gold)) 28%, transparent); }
  .look-preview-shapes span:first-child { grid-row: span 2; min-height: 78px; background: linear-gradient(135deg, color-mix(in srgb, var(--look-color-primary, var(--gold)) 36%, transparent), color-mix(in srgb, var(--look-color-accent, var(--accent-fill)) 22%, transparent)); }
  .look-preview-shapes span:last-child { background: color-mix(in srgb, var(--look-color-secondary, var(--blue)) 24%, transparent); }
  @media (max-width: 520px) {
    .look-setting-grid { grid-template-columns: 1fr; }
  }
</style>
