<script>
  import { onMount } from 'svelte';
  import { sandboxFetch, formatOrbs } from '../api-client.js';
  import { NOTE_TEMPLATES, REFERENCE_TYPES } from '../domain/research.js';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let notes = $state([]);
  let ventures = $state([]);
  let saving = $state(false);
  let commentBusy = $state(null);
  let commentError = $state(null);
  let commentDrafts = $state({});

  // New-note draft: template, plain-text body, period window, and a list of
  // references. Each reference has a type and an id; statement/indicator
  // references use a fixed label id because the backend captures the
  // author's own statement / the aggregate pulse for the note period.
  let draft = $state({
    template: 'company-analysis',
    body: '',
    periodFrom: '',
    periodTo: '',
    references: [{ type: 'venture', id: '' }]
  });

  const REFERENCE_LABELS = {
    venture: 'Venture',
    transaction: 'Transaction',
    statement: 'My statement (note period)',
    indicator: 'Economy indicator (note period)'
  };

  async function loadNotes() {
    loading = true;
    error = null;
    try {
      const body = await sandboxFetch('/api/sandbox/research/notes', identity);
      notes = body.notes;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  async function loadVentures() {
    try {
      const body = await sandboxFetch('/api/sandbox/ventures', identity);
      ventures = body.ventures ?? [];
    } catch {
      // Venture selector is best-effort; a manual id input remains available.
      ventures = [];
    }
  }

  onMount(() => {
    loadNotes();
    loadVentures();
  });

  function addReference() {
    draft.references = [...draft.references, { type: 'venture', id: '' }];
  }

  function removeReference(index) {
    draft.references = draft.references.filter((_, i) => i !== index);
  }

  function updateReference(index, patch) {
    draft.references = draft.references.map((ref, i) => (i === index ? { ...ref, ...patch } : ref));
  }

  function referenceIdFor(ref) {
    // statement and indicator references capture the author's own data for
    // the note period; the id is just a label and must be non-empty.
    if (ref.type === 'statement') return 'statement';
    if (ref.type === 'indicator') return 'pulse';
    return ref.id.trim();
  }

  async function saveNote(event) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    error = null;
    try {
      const references = draft.references
        .map((ref) => ({ type: ref.type, id: referenceIdFor(ref) }))
        .filter((ref) => ref.id.length > 0);
      if (references.length === 0) {
        throw new Error('Cite at least one reference to save a note');
      }
      const period =
        draft.periodFrom || draft.periodTo
          ? {
              from: draft.periodFrom ? new Date(draft.periodFrom).toISOString() : null,
              to: draft.periodTo ? new Date(draft.periodTo).toISOString() : null
            }
          : null;
      await sandboxFetch('/api/sandbox/research/notes', identity, {
        method: 'POST',
        body: { template: draft.template, body: draft.body, references, period }
      });
      draft = {
        template: 'company-analysis',
        body: '',
        periodFrom: '',
        periodTo: '',
        references: [{ type: 'venture', id: '' }]
      };
      await loadNotes();
    } catch (cause) {
      error = cause.message;
    } finally {
      saving = false;
    }
  }

  async function submitComment(noteId) {
    const body = commentDrafts[noteId]?.trim();
    if (!body || commentBusy) return;
    commentBusy = noteId;
    commentError = null;
    try {
      await sandboxFetch(`/api/sandbox/research/notes/${encodeURIComponent(noteId)}/comments`, identity, {
        method: 'POST',
        body: { body }
      });
      commentDrafts[noteId] = '';
      await loadNotes();
    } catch (cause) {
      commentError = cause.message;
    } finally {
      commentBusy = null;
    }
  }

  function formatDate(value) {
    if (!value) return '—';
    return new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York' });
  }
</script>

<section class="portal-page" aria-labelledby="research-heading">
  <PageHeading
    id="research-heading"
    kicker="Member analysis · immutable snapshots"
    title="Research"
    subtitle="Document your analysis with period-scoped evidence. Notes and comments are plain text; private financial records stay protected."
    status="Snapshot research"
  />

  {#if error || commentError}
    <p role="alert">{error ?? commentError}</p>
  {/if}

  <h3>New case note</h3>
  <form onsubmit={saveNote} class="note-form panel">
    <label>
      Template
      <select bind:value={draft.template}>
        {#each NOTE_TEMPLATES as template (template)}
          <option value={template}>{template}</option>
        {/each}
      </select>
    </label>

    <fieldset class="period-fieldset">
      <legend>Note period (optional; indicator references use this period)</legend>
      <label>
        From
        <input type="datetime-local" bind:value={draft.periodFrom} />
      </label>
      <label>
        To
        <input type="datetime-local" bind:value={draft.periodTo} />
      </label>
    </fieldset>

    <fieldset class="references-fieldset">
      <legend>Cited references</legend>
      {#each draft.references as ref, index (index)}
        <div class="reference-row">
          <label>
            Type
            <select
              value={ref.type}
              onchange={(e) => updateReference(index, { type: e.currentTarget.value })}
            >
              {#each REFERENCE_TYPES as type (type)}
                <option value={type}>{REFERENCE_LABELS[type] ?? type}</option>
              {/each}
            </select>
          </label>
          {#if ref.type === 'venture'}
            <label>
              Venture
              <select value={ref.id} onchange={(e) => updateReference(index, { id: e.currentTarget.value })}>
                <option value="">Select a venture…</option>
                {#each ventures as venture (venture.id)}
                  <option value={venture.id}>{venture.name}</option>
                {/each}
              </select>
            </label>
            <label>
              Or venture id
              <input bind:value={ref.id} placeholder="venture id" />
            </label>
          {:else if ref.type === 'transaction'}
            <label>
              Transaction (journal entry) id
              <input bind:value={ref.id} placeholder="entry id" />
            </label>
          {:else}
            <p class="reference-hint">{REFERENCE_LABELS[ref.type]} — captured automatically for the note period.</p>
          {/if}
          <button type="button" class="remove-ref" onclick={() => removeReference(index)} aria-label="Remove reference">
            Remove
          </button>
        </div>
      {/each}
      <button type="button" onclick={addReference}>Add reference</button>
    </fieldset>

    <label>
      Note (plain text)
      <textarea bind:value={draft.body} required maxlength="10000" rows="4"></textarea>
    </label>
    <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save note'}</button>
  </form>

  <h3>Case notes</h3>
  {#if loading}
    <p role="status">Loading notes…</p>
  {:else if notes.length === 0}
    <p role="status">No case notes yet.</p>
  {:else}
    <ul class="note-list">
      {#each notes as note (note.id)}
        <li>
          <h4>{note.template} — by {note.authorAlias ?? 'member'}</h4>
          <!-- Bodies render as escaped text; HTML/script-like input is inert. -->
          <p>{note.body}</p>
          {#if note.periodFrom || note.periodTo}
            <p class="note-meta">
              Period: {formatDate(note.periodFrom)} → {formatDate(note.periodTo)}
            </p>
          {/if}
          <p class="note-meta">
            {note.references.length} cited snapshot(s) · saved {formatDate(note.createdAt)}
          </p>

          <details>
            <summary>Cited snapshots</summary>
            <ul class="snapshot-list">
              {#each note.references as reference (reference.key)}
                <li>
                  <h5>{REFERENCE_LABELS[reference.type] ?? reference.type} <span class="opaque-id">({reference.id})</span></h5>
                  {#if reference.type === 'venture' && reference.snapshot?.venture}
                    <dl class="snapshot-grid">
                      <dt>Venture</dt><dd>{reference.snapshot.venture.name}</dd>
                      <dt>Sector</dt><dd>{reference.snapshot.venture.sector}</dd>
                      <dt>Borough</dt><dd>{reference.snapshot.venture.borough}</dd>
                      <dt>Offer</dt><dd>{reference.snapshot.venture.offer}</dd>
                      <dt>Price</dt><dd class="amount">{formatOrbs(reference.snapshot.venture.price)}</dd>
                      <dt>Unit cost</dt><dd class="amount">{formatOrbs(reference.snapshot.venture.unitCost)}</dd>
                      <dt>Status</dt><dd>{reference.snapshot.venture.status}</dd>
                    </dl>
                    {#if reference.snapshot.owners?.length}
                      <p class="snapshot-sub">Owners (aliases only):</p>
                      <ul>
                        {#each reference.snapshot.owners as owner, index (index)}
                          <li>{owner.alias} — {owner.share}%</li>
                        {/each}
                      </ul>
                    {/if}
                  {:else if reference.type === 'transaction' && reference.snapshot?.entry}
                    <dl class="snapshot-grid">
                      <dt>Occurred</dt><dd>{formatDate(reference.snapshot.entry.occurred_at ?? reference.snapshot.entry.occurredAt)}</dd>
                      <dt>Memo</dt><dd>{reference.snapshot.entry.memo ?? '—'}</dd>
                    </dl>
                    {#if reference.snapshot.lines?.length}
                      <p class="snapshot-sub">Journal lines (pseudonymized):</p>
                      <ul>
                        {#each reference.snapshot.lines as line, index (index)}
                          <li>
                            {line.ownerAlias ?? 'member'}: debit {formatOrbs(line.debit)}, credit {formatOrbs(line.credit)}
                            {line.description ? ` — ${line.description}` : ''}
                          </li>
                        {/each}
                      </ul>
                    {/if}
                  {:else if reference.type === 'statement' && reference.snapshot?.statementError}
                    <p role="alert">Statement totals are unavailable because this entry has an ambiguous cash-flow classification. The immutable reference and error are preserved.</p>
                  {:else if reference.type === 'statement' && reference.snapshot?.statements}
                    <p class="snapshot-sub">Statement totals for the note period:</p>
                    <pre class="snapshot-json">{JSON.stringify(reference.snapshot.statements, null, 2)}</pre>
                  {:else if reference.type === 'indicator' && reference.snapshot?.pulse}
                    <dl class="snapshot-grid">
                      <dt>Economy day</dt><dd>{reference.snapshot.pulse.economyDay}</dd>
                      <dt>Outstanding Orbs</dt><dd class="amount">{formatOrbs(reference.snapshot.pulse.supply?.outstandingOrbs)}</dd>
                      <dt>Transaction volume</dt><dd class="amount">{formatOrbs(reference.snapshot.pulse.transactionVolume)}</dd>
                      <dt>Active ventures</dt><dd>{reference.snapshot.pulse.activeVentures}</dd>
                    </dl>
                  {:else}
                    <pre class="snapshot-json">{JSON.stringify(reference.snapshot, null, 2)}</pre>
                  {/if}
                </li>
              {/each}
            </ul>
          </details>

          {#if note.comments.length > 0}
            <ul class="comment-list">
              {#each note.comments as comment (comment.id)}
                <li>{comment.authorAlias ?? 'member'}: {comment.body}</li>
              {/each}
            </ul>
          {/if}
          <form class="comment-form" onsubmit={(event) => { event.preventDefault(); submitComment(note.id); }}>
            <label>
              Add a club comment
              <textarea bind:value={commentDrafts[note.id]} maxlength="2000" rows="2"></textarea>
            </label>
            <button type="submit" disabled={commentBusy === note.id || !commentDrafts[note.id]?.trim()}>
              {commentBusy === note.id ? 'Saving…' : 'Add comment'}
            </button>
          </form>
        </li>
      {/each}
    </ul>
  {/if}
</section>
