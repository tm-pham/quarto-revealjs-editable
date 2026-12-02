/**
 * Speaker notes editor: a PowerPoint-style notes pane under the slide.
 *
 * Notes are edited as raw Quarto markdown (taken straight from the .qmd
 * source, not round-tripped through HTML), keyed by the *original* QMD
 * heading index so that slides added in the session don't shift them.
 * On save, `applyNotesEdits()` rewrites (or creates, or removes) the
 * `::: {.notes}` block of each edited slide.
 *
 * @module notes
 */

import { splitIntoSlideChunks } from './serialization.js';
import { getNotesFromChunk, applyNotesEdits } from './notes-qmd.js';
import { getQmdHeadingIndex } from './utils.js';
import { NewElementRegistry } from './registries.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {Map<number,string>} original heading index → edited notes */
export const notesEdits = new Map();

/** Applied in io.getTransformedQmd() before new slides are inserted. */
export function applyPendingNotes(qmd) {
  return applyNotesEdits(qmd, notesEdits);
}

/**
 * Map the current Reveal slide to its original QMD heading index.
 * @returns {number|null} null for title slide or slides added this session
 */
function currentOriginalHeadingIndex() {
  const slide = Reveal.getCurrentSlide();
  if (!slide) return null;
  if (NewElementRegistry.newSlides.some((s) => s.element === slide)) return null;
  const { h } = Reveal.getIndices();
  const qmdIdx = getQmdHeadingIndex(h);
  if (qmdIdx < 0) return null;
  return qmdIdx - NewElementRegistry.countNewSlidesBefore(qmdIdx);
}

function originalNotesFor(headingIdx) {
  const chunks = splitIntoSlideChunks(window._input_file || '');
  const chunk = chunks[headingIdx + 1];
  return chunk === undefined ? null : getNotesFromChunk(chunk);
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

let pane = null;
let textarea = null;
let status = null;
let activeIdx = null;

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** Mirror edits into the slide's <aside class="notes"> so speaker view (S) shows them. */
function updateSlideAside(text) {
  const slide = Reveal.getCurrentSlide();
  if (!slide) return;
  let aside = slide.querySelector(':scope > aside.notes');
  if (!text.trim()) {
    if (aside) aside.remove();
    return;
  }
  if (!aside) {
    aside = document.createElement('aside');
    aside.className = 'notes';
    slide.appendChild(aside);
  }
  aside.innerHTML = text
    .split(/\n\s*\n/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function loadCurrentSlide() {
  if (!pane) return;
  activeIdx = currentOriginalHeadingIndex();
  const orig = activeIdx === null ? null : originalNotesFor(activeIdx);
  if (activeIdx === null || orig === null) {
    textarea.value = '';
    textarea.disabled = true;
    textarea.placeholder = 'Notes can only be edited on slides that start with a "## " heading in the .qmd (not the title slide or slides added in this session).';
    status.textContent = '';
    return;
  }
  textarea.disabled = false;
  textarea.placeholder = 'Click to add speaker notes (Quarto markdown)';
  textarea.value = notesEdits.has(activeIdx) ? notesEdits.get(activeIdx) : orig;
  status.textContent = notesEdits.has(activeIdx) ? 'edited' : '';
}

function onInput() {
  if (activeIdx === null) return;
  const orig = originalNotesFor(activeIdx);
  if (textarea.value.replace(/\s+$/, '') === (orig || '').replace(/\s+$/, '')) {
    notesEdits.delete(activeIdx);
    status.textContent = '';
  } else {
    notesEdits.set(activeIdx, textarea.value);
    status.textContent = 'edited';
  }
  updateSlideAside(textarea.value);
}

function buildPane() {
  pane = document.createElement('div');
  pane.className = 'editable-notes-pane';
  pane.setAttribute('role', 'region');
  pane.setAttribute('aria-label', 'Speaker notes editor');
  pane.innerHTML = `
    <div class="editable-notes-resize" title="Drag to resize" role="separator" aria-orientation="horizontal"></div>
    <div class="editable-notes-header">
      <span class="editable-notes-title">Speaker notes</span>
      <span class="editable-notes-status"></span>
      <button type="button" class="editable-notes-speaker" title="Open speaker view (S)" aria-label="Open speaker view">Speaker view ↗</button>
    </div>
    <textarea class="editable-notes-text" spellcheck="true" aria-label="Speaker notes for the current slide"></textarea>`;
  textarea = pane.querySelector('textarea');
  status = pane.querySelector('.editable-notes-status');

  textarea.addEventListener('input', onInput);
  pane.querySelector('.editable-notes-speaker').addEventListener('click', openSpeakerView);
  // Keep Reveal navigation and the extension's undo shortcut out of the textarea
  ['keydown', 'keyup', 'keypress'].forEach((ev) =>
    textarea.addEventListener(ev, (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') textarea.blur();
    })
  );

  // Drag-to-resize
  const handle = pane.querySelector('.editable-notes-resize');
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const h = Math.min(Math.max(window.innerHeight - ev.clientY, 80), window.innerHeight * 0.7);
      setPaneHeight(h);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      window.dispatchEvent(new Event('resize'));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });

  document.body.appendChild(pane);
  Reveal.on('slidechanged', loadCurrentSlide);
}

/** Open reveal.js speaker view (same as pressing S). */
export function openSpeakerView() {
  const plugin = typeof Reveal !== 'undefined' && Reveal.getPlugin && Reveal.getPlugin('notes');
  if (plugin && plugin.open) plugin.open();
}

function setPaneHeight(px) {
  document.documentElement.style.setProperty('--editable-notes-height', `${Math.round(px)}px`);
}

/** Toggle the notes pane (toolbar button / N shortcut). */
export function toggleNotesPane(force) {
  if (!pane) buildPane();
  const root = document.documentElement; // same element as .has-editable-toolbar
  const open = typeof force === 'boolean' ? force : !root.classList.contains('has-notes-pane');
  root.classList.toggle('has-notes-pane', open);
  if (open) loadCurrentSlide();
  window.dispatchEvent(new Event('resize')); // let Reveal rescale into the smaller area
}

/** Register the N keyboard shortcut. */
export function setupNotesShortcut() {
  if (typeof Reveal === 'undefined' || !Reveal.addKeyBinding) return;
  Reveal.addKeyBinding({ keyCode: 78, key: 'N', description: 'Toggle speaker notes editor' }, () => toggleNotesPane());
}
