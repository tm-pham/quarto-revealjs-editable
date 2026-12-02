/**
 * Pure QMD helpers for reading and rewriting `::: {.notes}` blocks.
 * Kept free of DOM/Reveal imports so they can be unit-tested.
 * @module notes-qmd
 */

import { splitIntoSlideChunks } from './serialization.js';

// ---------------------------------------------------------------------------

const NOTES_OPEN = /^:{3,}\s*(\{[^}]*?(?<![\w-])\.notes(?![\w-])[^}]*\}|notes)\s*:*\s*$/;
const DIV_OPEN = /^:{3,}\s*\S/;
const DIV_CLOSE = /^:{3,}\s*$/;
const CODE_FENCE = /^\s*(`{3,}|~{3,})/;

/**
 * Locate the first `.notes` fenced div in a slide chunk.
 * Skips code blocks and tracks nested fenced divs.
 * @param {string} chunk - One slide's QMD source
 * @returns {{openLine:number, closeLine:number}|null} Line indices of the fences
 */
export function findNotesBlock(chunk) {
  const lines = chunk.split('\n');
  let inCode = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(CODE_FENCE);
    if (fence) {
      if (!inCode) inCode = fence[1][0];
      else if (fence[1][0] === inCode) inCode = null;
      continue;
    }
    if (inCode) continue;
    if (NOTES_OPEN.test(line)) {
      let depth = 1;
      let code = null;
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j];
        const f = l.match(CODE_FENCE);
        if (f) {
          if (!code) code = f[1][0];
          else if (f[1][0] === code) code = null;
          continue;
        }
        if (code) continue;
        if (DIV_CLOSE.test(l)) {
          depth--;
          if (depth === 0) return { openLine: i, closeLine: j };
        } else if (DIV_OPEN.test(l)) {
          depth++;
        }
      }
      return null; // unclosed — leave it alone
    }
  }
  return null;
}

/**
 * Read the notes markdown of a slide chunk ('' if there are none).
 * @param {string} chunk
 * @returns {string}
 */
export function getNotesFromChunk(chunk) {
  const block = findNotesBlock(chunk);
  if (!block) return '';
  return chunk.split('\n').slice(block.openLine + 1, block.closeLine).join('\n');
}

/**
 * Return the chunk with its notes replaced by `notes`.
 * Empty notes remove the block; missing block is appended at the slide's end.
 * @param {string} chunk
 * @param {string} notes
 * @returns {string}
 */
export function setNotesInChunk(chunk, notes) {
  const text = notes.replace(/\s+$/, '');
  const block = findNotesBlock(chunk);
  const lines = chunk.split('\n');

  if (block) {
    if (text === '') {
      let start = block.openLine;
      // also drop one blank line preceding the block
      if (start > 0 && lines[start - 1].trim() === '') start--;
      lines.splice(start, block.closeLine - start + 1);
    } else {
      lines.splice(block.openLine + 1, block.closeLine - block.openLine - 1, ...text.split('\n'));
    }
    return lines.join('\n');
  }

  if (text === '') return chunk;

  const trailing = chunk.match(/\s*$/)[0];
  const body = chunk.slice(0, chunk.length - trailing.length);
  const tail = trailing.includes('\n\n') ? trailing : '\n';
  return `${body}\n\n::: {.notes}\n${text}\n:::${tail}`;
}

/**
 * Apply notes edits to the full QMD source.
 * @param {string} qmd
 * @param {Map<number,string>} edits - original heading index → notes markdown
 * @returns {string}
 */
export function applyNotesEdits(qmd, edits) {
  if (!edits || edits.size === 0) return qmd;
  const chunks = splitIntoSlideChunks(qmd);
  for (const [headingIdx, notes] of edits) {
    const k = headingIdx + 1;
    if (k < 1 || k >= chunks.length) continue;
    chunks[k] = setNotesInChunk(chunks[k], notes);
  }
  return chunks.join('');
}

