import { describe, it, expect, vi } from 'vitest';

// Stub DOM-dependent modules pulled in via serialization.js
vi.mock('../quill.js', () => ({ quillInstances: new Map() }));
vi.mock('../editable-element.js', () => ({ editableRegistry: new Map() }));
vi.mock('../registries.js', () => ({ NewElementRegistry: { newSlides: [] } }));
import { findNotesBlock, getNotesFromChunk, setNotesInChunk, applyNotesEdits } from '../notes-qmd.js';

const qmd = `---
title: "Talk"
format: revealjs
---

## First

Content one

::: {.notes}
Old note one.

Second para.
:::

## Second

\`\`\`{r}
#| echo: false
cat(":::")
\`\`\`

## Third

::: notes
Bare syntax note
::: {.callout-note}
nested
:::
end
:::
`;

describe('findNotesBlock', () => {
  it('finds {.notes} blocks', () => {
    expect(getNotesFromChunk('## A\n\n::: {.notes}\nhi\n:::\n')).toBe('hi');
  });
  it('handles bare syntax and nested divs', () => {
    expect(getNotesFromChunk('## T\n\n::: notes\na\n::: {.x}\nb\n:::\nc\n:::\n')).toBe('a\n::: {.x}\nb\n:::\nc');
  });
  it('ignores ::: inside code blocks and non-notes classes', () => {
    expect(findNotesBlock('## S\n\n```\n::: {.notes}\n```\n')).toBeNull();
    expect(findNotesBlock('## S\n\n::: {.notesy}\nx\n:::\n')).toBeNull();
  });
  it('matches .notes among other attributes', () => {
    expect(getNotesFromChunk('## S\n\n:::: {#id .notes key="v"}\nx\n::::\n')).toBe('x');
  });
});

describe('setNotesInChunk', () => {
  it('replaces existing notes', () => {
    expect(setNotesInChunk('## A\n\nbody\n\n::: {.notes}\nold\n:::\n\n', 'new\nlines'))
      .toBe('## A\n\nbody\n\n::: {.notes}\nnew\nlines\n:::\n\n');
  });
  it('appends notes when none exist, keeping spacing', () => {
    expect(setNotesInChunk('## A\n\nbody\n\n', 'hi')).toBe('## A\n\nbody\n\n::: {.notes}\nhi\n:::\n\n');
    expect(setNotesInChunk('## A\n\nbody\n', 'hi')).toBe('## A\n\nbody\n\n::: {.notes}\nhi\n:::\n');
  });
  it('removes the block when notes are cleared', () => {
    expect(setNotesInChunk('## A\n\nbody\n\n::: {.notes}\nold\n:::\n\n', '  ')).toBe('## A\n\nbody\n\n');
  });
  it('is a no-op for empty notes on a slide without notes', () => {
    expect(setNotesInChunk('## A\n\nbody\n', '')).toBe('## A\n\nbody\n');
  });
});

describe('applyNotesEdits', () => {
  it('returns input unchanged with no edits', () => {
    expect(applyNotesEdits(qmd, new Map())).toBe(qmd);
  });
  it('edits only the targeted slides and preserves YAML and code', () => {
    const out = applyNotesEdits(qmd, new Map([[0, 'New one.'], [1, 'Added two.']]));
    expect(out).toContain('---\ntitle: "Talk"\nformat: revealjs\n---');
    expect(out).toContain('::: {.notes}\nNew one.\n:::');
    expect(out).not.toContain('Old note one.');
    expect(out).toContain('cat(":::")\n```\n\n::: {.notes}\nAdded two.\n:::\n\n## Third');
    expect(out).toContain('::: notes\nBare syntax note');
  });
  it('ignores out-of-range indices', () => {
    expect(applyNotesEdits(qmd, new Map([[42, 'x']]))).toBe(qmd);
  });
});
