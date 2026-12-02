// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const { TESTING_DIR } = require('./test-helpers');

test.describe('Speaker notes editor', () => {
  test.beforeAll(async () => {
    const htmlPath = path.join(TESTING_DIR, 'speaker-notes.html');
    if (!fs.existsSync(htmlPath)) {
      execSync('quarto render speaker-notes.qmd', { cwd: TESTING_DIR, stdio: 'inherit' });
    }
  });

  async function setup(page) {
    await page.goto(`file://${path.join(TESTING_DIR, 'speaker-notes.html')}`);
    await page.waitForFunction(() => window.Reveal && window.Reveal.isReady());
    await page.waitForSelector('#editable-toolbar');
  }

  async function goTo(page, h) {
    await page.evaluate((i) => window.Reveal.slide(i), h);
    await page.waitForFunction((i) => window.Reveal.getIndices().h === i, h);
  }

  const notes = '.editable-notes-text';

  test('Notes button toggles the pane', async ({ page }) => {
    await setup(page);
    await expect(page.locator('.editable-notes-pane')).toBeHidden();
    await page.click('.toolbar-notes');
    await expect(page.locator('.editable-notes-pane')).toBeVisible();
    await page.click('.toolbar-notes');
    await expect(page.locator('.editable-notes-pane')).toBeHidden();
  });

  test('N shortcut toggles the pane', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('n');
    await expect(page.locator('.editable-notes-pane')).toBeVisible();
  });

  test('Loads existing notes and disables the title slide', async ({ page }) => {
    await setup(page);
    await page.click('.toolbar-notes');
    await goTo(page, 0);
    await expect(page.locator(notes)).toBeDisabled();
    await goTo(page, 1);
    await expect(page.locator(notes)).toHaveValue('Original note.');
    await goTo(page, 2);
    await expect(page.locator(notes)).toHaveValue('');
    await goTo(page, 3);
    await expect(page.locator(notes)).toHaveValue('Bare syntax note.');
  });

  test('Typing does not navigate slides', async ({ page }) => {
    await setup(page);
    await page.click('.toolbar-notes');
    await goTo(page, 1);
    await page.click(notes);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('n');
    expect(await page.evaluate(() => window.Reveal.getIndices().h)).toBe(1);
    await expect(page.locator('.editable-notes-pane')).toBeVisible();
  });

  test('Edits, creates and removes notes on save', async ({ page }) => {
    await setup(page);
    await page.click('.toolbar-notes');

    await goTo(page, 1);
    await page.fill(notes, 'Edited note.\n\nSecond paragraph.');
    await expect(page.locator('.editable-notes-status')).toHaveText('edited');
    // mirrored into speaker view aside
    const aside = await page.evaluate(() => window.Reveal.getCurrentSlide().querySelector('aside.notes').textContent);
    expect(aside).toContain('Second paragraph.');

    await goTo(page, 2);
    await page.fill(notes, 'Brand new note.');

    await goTo(page, 3);
    await page.fill(notes, '');

    // edits persist when navigating back
    await goTo(page, 1);
    await expect(page.locator(notes)).toHaveValue('Edited note.\n\nSecond paragraph.');

    const qmd = await page.evaluate(() => window.editable.getTransformedQmd());
    expect(qmd).toContain('::: {.notes}\nEdited note.\n\nSecond paragraph.\n:::');
    expect(qmd).not.toContain('Original note.');
    // new block goes after the code block, which is left untouched
    const code = qmd.indexOf('not a real notes block (inside code)');
    const added = qmd.indexOf('::: {.notes}\nBrand new note.\n:::');
    expect(code).toBeGreaterThan(-1);
    expect(added).toBeGreaterThan(code);
    expect(added).toBeLessThan(qmd.indexOf('## Bare notes'));
    // cleared block removed
    expect(qmd).not.toContain('Bare syntax note.');
    expect(qmd).not.toContain('::: notes');
  });

  test('Unchanged notes leave the source untouched', async ({ page }) => {
    await setup(page);
    await page.click('.toolbar-notes');
    await goTo(page, 1);
    await page.fill(notes, 'temp');
    await page.fill(notes, 'Original note.');
    const qmd = await page.evaluate(() => window.editable.getTransformedQmd());
    const original = await page.evaluate(() => window._input_file);
    expect(qmd).toBe(original);
  });

  test('Slides and the slide menu stay clear of the top bar and notes pane', async ({ page }) => {
    await setup(page);
    const rect = (sel) => page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    }, sel);

    // Menu header must not sit under the top bar
    await page.evaluate(() => window.Reveal.getPlugin('menu').openMenu());
    await page.waitForTimeout(400);
    const bar = await rect('#editable-toolbar');
    const menu = await rect('.slide-menu-wrapper .slide-menu');
    expect(menu.top).toBeGreaterThanOrEqual(bar.bottom - 1);
    await page.evaluate(() => window.Reveal.getPlugin('menu').closeMenu());

    await page.click('.toolbar-notes');
    await page.waitForTimeout(300);
    const pane = await rect('.editable-notes-pane');
    const reveal = await rect('.reveal');
    const button = await rect('.slide-menu-button');
    expect(reveal.bottom).toBeLessThanOrEqual(pane.top + 1);
    expect(button.bottom).toBeLessThanOrEqual(pane.top);
  });

  test('Speaker view button opens the speaker view', async ({ page, context }) => {
    await setup(page);
    await page.click('.toolbar-notes');
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.click('.editable-notes-speaker'),
    ]);
    expect(popup).toBeTruthy();
  });
});
