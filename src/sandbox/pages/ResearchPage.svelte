<script>
  import { onMount } from 'svelte';
  import { sandboxFetch } from '../api-client.js';
  import { NOTE_TEMPLATES } from '../domain/research.js';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let notes = $state([]);
  let saving = $state(false);
  let commentBusy = $state(null);
  let commentError = $state(null);
  let commentDrafts = $state({});

  let draft = $state({ template: 'company-analysis', body: '', ventureId: '' });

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

  onMount(loadNotes);

  async function saveNote(event) {
    event.preventDefault();
    saving = true;
    error = null;
    try {
      const references = draft.ventureId.trim()
        ? [{ type: 'venture', id: draft.ventureId.trim() }]
        : [];
      if (references.length === 0) {
        throw new Error('Cite at least one venture to save a note');
      }
      await sandboxFetch('/api/sandbox/research/notes', identity, {
        method: 'POST',
        body: { template: draft.template, body: draft.body, references, period: null }
      });
      draft = { template: 'company-analysis', body: '', ventureId: '' };
      await loadNotes();
    } catch (cause) {
      error = cause.message;
    } finally {
      saving = false;
    }
  }

  async function submitComment(noteId) {
    const body = commentDrafts[noteId]?.trim();
    if (!body) return;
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
</script>

<section aria-labelledby="research-heading">
  <h2 id="research-heading">Research</h2>

  {#if error || commentError}
    <p role="alert">{error ?? commentError}</p>
  {/if}

  <h3>New case note</h3>
  <form onsubmit={saveNote} class="note-form">
    <label>
      Template
      <select bind:value={draft.template}>
        {#each NOTE_TEMPLATES as template (template)}
          <option value={template}>{template}</option>
        {/each}
      </select>
    </label>
    <label>
      Cite venture id
      <input bind:value={draft.ventureId} placeholder="venture id" />
    </label>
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
          <h4>{note.template} — by {note.authorAlias ?? note.authorId}</h4>
          <!-- Bodies render as escaped text; HTML/script-like input is inert. -->
          <p>{note.body}</p>
          <p class="note-meta">
            {note.references.length} cited snapshot(s) · saved {new Date(note.createdAt).toLocaleString('en-US', { timeZone: 'America/New_York' })}
          </p>
          <details>
            <summary>Cited snapshots</summary>
            <pre>{JSON.stringify(note.references, null, 2)}</pre>
          </details>
          {#if note.comments.length > 0}
            <ul>
              {#each note.comments as comment (comment.id)}
                <li>{comment.authorAlias ?? comment.authorId}: {comment.body}</li>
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

<style>
  .note-form {
    display: grid;
    gap: 0.5rem;
    max-width: 32rem;
    margin-bottom: 1rem;
  }
  .note-form label {
    display: grid;
    gap: 0.25rem;
  }
  input,
  select,
  textarea {
    background: var(--sandbox-raised);
    color: var(--sandbox-text);
    border: 1px solid var(--sandbox-muted);
    border-radius: 8px;
    padding: 0.35rem 0.5rem;
    font: inherit;
  }
  button {
    background: var(--sandbox-accent);
    color: var(--sandbox-accent-contrast);
    border: none;
    border-radius: 8px;
    padding: 0.5rem 1rem;
    font: inherit;
    cursor: pointer;
    max-width: 10rem;
  }
  .comment-form {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
  .comment-form label {
    display: grid;
    gap: 0.25rem;
  }
  pre {
    max-width: 100%;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .note-list {
    list-style: none;
    padding: 0;
  }
  .note-list > li {
    border: 1px solid var(--sandbox-raised);
    border-radius: var(--sandbox-radius);
    padding: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .note-meta {
    color: var(--sandbox-muted);
    font-size: 0.8rem;
  }
</style>
