// The complete webview (shell markup + bundled UI) against a simulated extension host.
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, copyFile, cp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const folder = resolve('test-results/webview'); await mkdir(folder, { recursive: true });
await build({ stdin: { contents: `export { buildReview } from './src/core'; export { shellHtml } from './src/shell'; export { setLocale } from './src/i18n';`, resolveDir: resolve('.'), loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile: join(folder, 'host.mjs'), logLevel: 'error' });
await build({ entryPoints: ['src/webview.ts'], bundle: true, outfile: join(folder, 'webview.js'), platform: 'browser', target: 'chrome120', format: 'iife', logLevel: 'error',
  loader: { '.woff2': 'file', '.woff': 'empty', '.ttf': 'empty' }, assetNames: 'fonts/[name]-[hash]' });
await copyFile('media/review.css', join(folder, 'review.css'));
const host = await import(pathToFileURL(join(folder, 'host.mjs')).href);

async function page(locale) {
  host.setLocale(locale);
  const nonce = 'test' + locale;
  const html = host.shellHtml({ cspSource: "file: 'self'", nonce, css: 'review.css', editorCss: 'webview.css', script: 'webview.js' })
    .replace(`<script nonce="${nonce}"`, `<script nonce="${nonce}">window.__posted=[];window.acquireVsCodeApi=()=>({postMessage:m=>window.__posted.push(JSON.parse(JSON.stringify(m))),setState:s=>{window.__state=s},getState:()=>window.__state});</script><script nonce="${nonce}"`);
  const file = join(folder, `index-${locale}.html`);
  await writeFile(file, html.replace('<body>', '<body class="vscode-light">'));
  return pathToFileURL(file).href;
}
function state(before, after, extra = {}) {
  const review = host.buildReview(before, after);
  return { uri: 'file:///work/doc.md', name: 'doc.md', html: review.html, revision: review.revision, count: review.hunks.length, hunks: review.hunks,
    baselineMarkdown: before, confirmedMarkdown: before, updatedAt: new Date().toISOString(), dirty: false, markdown: after, settings: { math: true, maxBytes: 524288 }, ...extra };
}
const before = `---
title: Design
owner: team
---

# Overview

This paragraph is
hard-wrapped across lines.

> [!WARNING]
> Check the settings.

Euler $e^{i\\pi}+1=0$ and a note[^1]. Press <kbd>K</kbd>.

$$
\\sum_{i=1}^n x_i
$$

See [setup](#setup), [guide](./guide.md), [[Other Page]] and https://example.com.

## Setup

[^1]: The note.
`;
const after = before.replace('Check the settings.', 'Check the new settings.');

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : process.env.CI ? { headless: true } : { headless: true, channel: 'chrome' });
const posted = p => p.evaluate(() => window.__posted);
const send = (p, message) => p.evaluate(m => window.postMessage(m, '*'), message);
try {
  const p = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(await page('ja'));
  await expect.poll(() => posted(p).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  await send(p, { type: 'update', state: state(before, after) });
  // Syntax renders as content, not escaped text.
  await expect(p.locator('.raw-block-view.raw-frontmatter th').first()).toHaveText('title');
  await expect(p.locator('.ProseMirror .katex')).toHaveCount(2);
  await expect(p.locator('.ProseMirror [data-alert="warning"]')).toHaveText('警告');
  await expect(p.locator('.ProseMirror sup.raw-footnote')).toHaveText('1');
  await expect(p.locator('.ProseMirror .raw-html').first()).toHaveText('<kbd>');
  await expect(p.locator('.ProseMirror .wiki-link')).toHaveText('Other Page');
  await expect(p.locator('.ProseMirror .md-autolink')).toHaveText('https://example.com');
  const alertColor = await p.locator('.ProseMirror blockquote').evaluate(el => getComputedStyle(el).borderLeftColor);
  expect(alertColor).toBe('rgb(210, 153, 34)');
  // One change card for the edited quote; confirming posts that hunk.
  await expect(p.locator('.inline-review')).toHaveCount(1);
  await p.locator('.inline-review .confirm-change').click({ force: true });
  await expect.poll(() => posted(p).then(m => m.find(x => x.type === 'reviewHunk')?.id)).toBeTruthy();
  await send(p, { type: 'update', state: state(after, after) });
  await expect(p.locator('#empty')).toBeVisible();
  // ⌘/Ctrl+click opens links through the host; in-document anchors scroll locally.
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await p.locator('.ProseMirror a[data-href="./guide.md"]').click({ modifiers: [modifier] });
  await p.locator('.ProseMirror .wiki-link').click({ modifiers: [modifier] });
  await p.locator('.ProseMirror .md-autolink').click({ modifiers: [modifier] });
  await p.locator('.ProseMirror a[data-href="#setup"]').click({ modifiers: [modifier] });
  await p.locator('.ProseMirror a[data-href="./guide.md"]').click();
  const links = (await posted(p)).filter(m => m.type === 'openLink');
  expect(links).toEqual([{ type: 'openLink', href: './guide.md' }, { type: 'openLink', wiki: 'Other Page' }, { type: 'openLink', href: 'https://example.com' }]);
  // Footnote reference jumps to its definition.
  await p.locator('.ProseMirror sup.raw-footnote').click({ modifiers: [modifier] });
  await expect.poll(() => p.evaluate(() => { const s = window.getSelection(); return s?.anchorNode?.parentElement?.closest('p')?.textContent ?? document.activeElement?.className; })).toBeTruthy();
  // Host-validated broken links are marked and counted.
  await send(p, { type: 'links', broken: { './guide.md': 'リンク先のファイルが見つかりません' } });
  await expect(p.locator('.ProseMirror .broken-link')).toHaveCount(1);
  await p.locator('#more-tools').click();
  await expect(p.locator('#link-status')).toHaveText('⚠ リンク切れ 1件');
  // Review-wide host commands from the ⋯ menu.
  await p.locator('#text-diff').click();
  await p.locator('#more-tools').click(); await p.locator('#export-summary').click();
  expect((await posted(p)).filter(m => m.type === 'hostCommand').map(m => m.command)).toEqual(['textDiff', 'exportSummary']);
  // Raw inline syntax is edited as Markdown and saved verbatim.
  await p.locator('.ProseMirror .raw-math .katex-html').first().dblclick();
  await expect(p.locator('#raw-form')).toBeVisible();
  await expect(p.locator('#raw-source')).toHaveValue('$e^{i\\pi}+1=0$');
  await p.locator('#raw-source').fill('$a_1 * b_2$');
  await p.locator('#raw-form button[type=submit]').click();
  await expect.poll(() => posted(p).then(m => m.filter(x => x.type === 'draft').at(-1)?.text ?? '')).toContain('Euler $a_1 * b_2$ and');
  // Typing keeps hard wraps and turns **text** into bold.
  await p.locator('.ProseMirror p', { hasText: 'This paragraph is' }).click();
  await p.keyboard.press('End'); await p.keyboard.type(' **bold**');
  const draft = await posted(p).then(m => m.filter(x => x.type === 'draft').at(-1).text);
  expect(draft).toContain('This paragraph is\nhard-wrapped across lines. **bold**');
  expect(draft).toContain('---\ntitle: Design\nowner: team\n---');
  expect(draft).toContain('> [!WARNING]\n> Check the new settings.');
  expect(draft).toContain('Press <kbd>K</kbd>.');
  expect(await p.locator('.ProseMirror strong', { hasText: 'bold' }).count()).toBe(1);
  // Palette commands drive the same controls.
  await send(p, { type: 'update', state: state(before, after.replace('Press', 'Hit')) });
  await send(p, { type: 'command', name: 'next' });
  expect(errors).toEqual([]);

  // Japanese IME: composing in the raw source form never submits it early, and composing
  // next to math and footnotes keeps those raw nodes byte for byte.
  const cdp = await p.context().newCDPSession(p);
  const compose = text => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  const commit = text => cdp.send('Input.insertText', { text });
  await send(p, { type: 'update', state: state(before, after) });
  await p.locator('.ProseMirror sup.raw-footnote').dblclick();
  await expect(p.locator('#raw-form')).toBeVisible();
  await p.locator('#raw-source').fill('');
  await compose('ちゅう'); await expect(p.locator('#raw-form')).toBeVisible();
  await compose('注'); await commit('注');
  await expect(p.locator('#raw-form')).toBeVisible();
  await expect(p.locator('#raw-source')).toHaveValue('注');
  await p.locator('#raw-source').fill('[^1]注');
  await p.locator('#raw-source').press('Enter');
  await expect(p.locator('#raw-form')).toBeHidden();
  await expect.poll(() => posted(p).then(m => m.filter(x => x.type === 'draft').at(-1)?.text ?? '')).toContain('a note[^1]注. Press');
  const mathParagraph = p.locator('.ProseMirror p', { hasText: 'Euler' });
  await mathParagraph.click(); await p.keyboard.press('End');
  await compose('すうしき'); await compose('数式'); await commit('数式');
  await expect.poll(() => posted(p).then(m => m.filter(x => x.type === 'draft').at(-1)?.text ?? '')).toContain('Euler $a_1 * b_2$ and a note[^1]注. Press <kbd>K</kbd>.数式\n');
  expect(errors).toEqual([]);

  // Automated accessibility audit of the new controls and rendered syntax (axe-core, WCAG 2 A/AA).
  const audit = await browser.newContext({ bypassCSP: true, viewport: { width: 1100, height: 900 } });
  const a11y = await audit.newPage();
  await a11y.goto(await page('ja'));
  await expect.poll(() => posted(a11y).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  await send(a11y, { type: 'update', state: state(before, after) });
  await send(a11y, { type: 'links', broken: { './guide.md': 'missing' } });
  await expect(a11y.locator('.ProseMirror .katex')).toHaveCount(2);
  await a11y.addScriptTag({ path: resolve('node_modules/axe-core/axe.min.js') });
  const scan = async (label) => {
    const { violations, passed } = await a11y.evaluate(async () => {
      const run = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] });
      return { passed: run.passes.length, violations: run.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 5) })) };
    });
    expect(passed, label).toBeGreaterThan(10);
    expect(violations, label).toEqual([]);
    console.log(`axe: ${label} — ${passed} rules passed, no serious or critical violations`);
  };
  await scan('document with front matter, math, alerts, footnotes, HTML and links');
  await a11y.locator('#more-tools').click(); await scan('⋯ menu with Git, diff, reset and summary commands');
  await a11y.keyboard.press('Escape');
  await a11y.locator('.ProseMirror .raw-math .katex-html').first().dblclick(); await scan('raw source form');
  await a11y.keyboard.press('Escape'); await a11y.locator('#raw-cancel').click();
  // What assistive technology receives: the accessibility tree built by Chromium.
  const tree = await a11y.locator('body').ariaSnapshot();
  for (const expected of [
    /row "title Design"/,                     // front matter is a real table
    /math/,                                   // KaTeX exposes MathML, not only drawn glyphs
    /button "変更 1 を戻す"/, /button "変更 1 を確認済みにする"/,
    /textbox "Markdownを直接編集"/,
    /button "その他の操作"/,
  ]) expect(tree, 'accessibility tree').toMatch(expected);
  const alert = await a11y.locator('.ProseMirror blockquote').ariaSnapshot();
  expect(alert).toContain('警告'); expect(alert).toContain('Check the new settings.');
  const status = await a11y.locator('#link-status').evaluate(el => ({ text: el.textContent, title: el.title }));
  expect(status).toEqual({ text: '⚠ リンク切れ 1件', title: 'missing: ./guide.md' });
  console.log('accessibility tree: tables, MathML, review buttons, editor textbox and alerts are exposed with names');
  await audit.close();

  // The editing toolbar: one row above Preview, lined up with the text and hidden from ⋯. Icon buttons with named
  // tooltips, a block menu, a table size grid and link and image dialogs write the Markdown for people who do not know it.
  const easy = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const easyErrors = []; easy.on('pageerror', e => easyErrors.push(e.message)); easy.on('console', m => { if (m.type() === 'error') easyErrors.push(m.text()); });
  await easy.goto(await page('ja'));
  await expect.poll(() => posted(easy).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  const minutes = '# 議事録\n\n## 決まったこと\n\nリリースは12月15日\n\n## 決まったこと\n\n案内文を準備する\n';
  const off = { math: true, maxBytes: 524288, toolbar: true };
  await send(easy, { type: 'update', state: state(minutes, minutes, { settings: off }) });
  const lastDraft = () => posted(easy).then(m => m.filter(x => x.type === 'draft').at(-1)?.text ?? '');
  // The editor reads caret moves from the browser asynchronously; pause like a person would before Enter.
  const key = async name => { await easy.keyboard.press(name); await easy.waitForTimeout(60); };
  // On by default, with nothing to switch in the header: the view switch and ⋯ only.
  await expect(easy.locator('#simple-toolbar')).toBeVisible();
  await expect(easy.locator('#simple-toolbar')).toHaveAccessibleName('編集ツールバー');
  await expect(easy.locator('.view-controls button')).toHaveCount(3);
  // Its first control starts where the text starts.
  const columnGap = async () => {
    const bar = await easy.locator('#simple-block-label').boundingBox();
    const text = await easy.locator('.ProseMirror p').first().evaluate(p => { const range = document.createRange(); range.selectNodeContents(p); return range.getClientRects()[0].left; });
    return Math.abs(bar.x - text);
  };
  expect(await columnGap()).toBeLessThanOrEqual(4);
  // ⋯ lists only what the bar lacks while it is shown, and hides it with a checked item.
  await easy.locator('#more-tools').click();
  await expect(easy.locator('#insert-tools [data-format="mermaid"]')).toBeVisible();
  for (const format of ['bullet', 'number', 'task', 'quote', 'rule', 'image', 'undo', 'redo']) await expect(easy.locator(`#insert-tools [data-format="${format}"]`)).toBeHidden();
  await expect(easy.locator('#toggle-toolbar')).toHaveAccessibleName('ツールバーを表示');
  await expect(easy.locator('#toggle-toolbar')).toHaveAttribute('aria-pressed', 'true');
  await easy.locator('#toggle-toolbar').click();
  await expect(easy.locator('#simple-toolbar')).toBeHidden();
  await expect(easy.locator('#tools-panel')).toBeHidden();
  expect((await posted(easy)).filter(m => m.type === 'setToolbar')).toEqual([{ type: 'setToolbar', value: false }]);
  await easy.locator('#more-tools').click();
  await expect(easy.locator('#toggle-toolbar')).toHaveAttribute('aria-pressed', 'false');
  await expect(easy.locator('#insert-tools [data-format="bullet"]')).toBeVisible();
  // Escape returns keyboard focus to ⋯, which names itself.
  await easy.keyboard.press('Escape');
  await expect(easy.locator('#more-tools')).toBeFocused();
  await expect(easy.locator('.ui-tooltip')).toHaveText('その他の操作');
  await easy.locator('#more-tools').evaluate(button => button.blur());
  // A host update that still carries the old setting does not undo the click; a real change does.
  await send(easy, { type: 'update', state: state(minutes, minutes, { settings: off }) });
  await expect(easy.locator('#simple-toolbar')).toBeHidden();
  await send(easy, { type: 'update', state: state(minutes, minutes, { settings: { ...off, toolbar: false } }) });
  await send(easy, { type: 'update', state: state(minutes, minutes, { settings: off }) });
  await expect(easy.locator('#simple-toolbar')).toBeVisible();
  await expect(easy.locator('#toggle-toolbar')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['太字', '斜体', '箇条書き', '番号付きリスト', 'チェックリスト', '表を挿入', '画像を挿入', 'リンクを追加', '引用', '区切り線', '元に戻す', 'やり直す']) await expect(easy.locator('#simple-toolbar').getByRole('button', { name, exact: true })).toBeVisible();
  // Icon buttons name themselves in a tooltip, with the shortcut for this platform.
  const tip = easy.locator('.ui-tooltip');
  await expect(tip).toBeHidden();
  await easy.locator('#simple-toolbar [data-format="bold"]').hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(/^太字/);
  await expect(tip.locator('kbd')).toHaveText(['Ctrl', 'B']);
  await expect(tip).toHaveAttribute('aria-hidden', 'true');
  const boldBox = await easy.locator('#simple-toolbar [data-format="bold"]').boundingBox(), tipBox = await tip.boundingBox();
  expect(tipBox.y).toBeGreaterThanOrEqual(boldBox.y + boldBox.height);
  await easy.locator('#simple-toolbar [data-format="number"]').hover();
  await expect(tip).toHaveText('番号付きリスト');
  await easy.mouse.move(600, 600);
  await expect(tip).toBeHidden();
  await expect(easy.locator('#simple-toolbar [data-format="redo"]')).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+Z Meta+Shift+Z');
  // One Tab stop; arrow keys move along the bar. Keyboard focus shows the tooltip at once; Escape hides it.
  await easy.locator('#more-tools').focus(); await easy.keyboard.press('Tab');
  await expect(easy.locator('#simple-block')).toBeFocused();
  await easy.keyboard.press('ArrowRight'); await expect(easy.locator('#simple-toolbar [data-format="bold"]')).toBeFocused();
  await expect(tip).toBeVisible(); await expect(tip).toHaveText(/^太字/);
  await easy.keyboard.press('Escape'); await expect(tip).toBeHidden();
  await expect(easy.locator('#simple-toolbar [data-format="bold"]')).toBeFocused();
  await easy.keyboard.press('End'); await expect(easy.locator('#simple-toolbar [data-format="redo"]')).toBeFocused();
  // Block menu: 本文 → 大見出し, by keyboard.
  await easy.locator('.ProseMirror p', { hasText: 'リリースは' }).click(); await easy.waitForTimeout(60);
  await expect(easy.locator('#simple-block-label')).toHaveText('本文');
  await easy.locator('#simple-block').click();
  await expect(easy.locator('#simple-block-menu')).toBeVisible();
  await expect(easy.locator('#simple-block-menu [data-block="paragraph"]')).toBeFocused();
  await expect(easy.locator('#simple-block-menu [data-block="paragraph"]')).toHaveAttribute('aria-checked', 'true');
  await easy.keyboard.press('Escape');
  await expect(easy.locator('#simple-block-menu')).toBeHidden(); await expect(easy.locator('#simple-block')).toBeFocused();
  await easy.keyboard.press('ArrowDown'); await easy.keyboard.press('Home');
  await expect(easy.locator('#simple-block-menu [data-block="h1"]')).toBeFocused();
  await easy.keyboard.press('Enter');
  await expect(easy.locator('#simple-block-menu')).toBeHidden();
  await expect.poll(lastDraft).toContain('\n# リリースは12月15日\n');
  await expect(easy.locator('#simple-block-label')).toHaveText('大見出し');
  await easy.locator('#simple-block').click(); await easy.locator('#simple-block-menu [data-block="paragraph"]').click();
  await expect.poll(lastDraft).toContain('\nリリースは12月15日\n');
  // Table size grid: 3 × 3 to start, arrows resize, Enter inserts and puts the cursor in the header row.
  await easy.locator('.ProseMirror p', { hasText: '案内文' }).click(); await easy.waitForTimeout(60); await key('End');
  await easy.locator('#simple-table').click();
  await expect(easy.locator('#table-picker')).toBeVisible();
  await expect(easy.locator('#table-picker-size')).toHaveText('3列 × 3行');
  await easy.keyboard.press('ArrowRight'); await easy.keyboard.press('ArrowDown');
  await expect(easy.locator('#table-picker-size')).toHaveText('4列 × 4行');
  await expect(easy.locator('#table-picker [data-rows="4"][data-columns="4"]')).toBeFocused();
  await expect(easy.locator('#table-picker .selected')).toHaveCount(16);
  await easy.keyboard.press('Enter');
  await expect(easy.locator('#table-picker')).toBeHidden();
  await easy.keyboard.type('項目');
  await expect.poll(lastDraft).toMatch(/\| 項目 +\|( +\|){3}\n\| -+ \|/);
  expect((await lastDraft()).match(/^\|.*\|$/gm)).toHaveLength(5);
  await easy.keyboard.press('Escape');
  // Link to a heading: duplicate titles get -1 like GitHub; the selected words become the link text.
  const target = easy.locator('.ProseMirror p', { hasText: '案内文を準備する' });
  await target.click(); await easy.waitForTimeout(60); await key('End'); await key('Shift+Home');
  await easy.locator('#simple-toolbar [data-format="link"]').click();
  await expect(easy.locator('#link-dialog')).toBeVisible();
  await expect(easy.locator('#link-text')).toHaveValue('案内文を準備する');
  await easy.getByRole('radio', { name: 'この文書の見出し', exact: true }).click();
  await expect(easy.locator('#link-headings .choice')).toHaveText(['議事録', '決まったこと', '決まったこと']);
  await easy.locator('#link-headings .choice').nth(2).click();
  await expect(easy.locator('#link-preview')).toHaveText('リンク先: #決まったこと-1');
  // Key hints are decoration: the buttons are named by their words only.
  await expect(easy.locator('#link-apply')).toHaveAccessibleName('追加する');
  await expect(easy.locator('#link-cancel')).toHaveAccessibleName('キャンセル');
  await easy.locator('#link-apply').click();
  await expect(easy.locator('#link-dialog')).toBeHidden();
  await expect.poll(lastDraft).toContain('[案内文を準備する](#決まったこと-1)');
  // The cursor in a link reopens it for editing, and it can be removed.
  await easy.locator('.ProseMirror a', { hasText: '案内文' }).click();
  await easy.locator('#simple-toolbar [data-format="link"]').click();
  await expect(easy.locator('#link-title')).toHaveText('リンクを編集');
  await expect(easy.locator('#link-headings input:checked')).toHaveValue('#決まったこと-1');
  await easy.locator('#link-remove').click();
  await expect.poll(lastDraft).toContain('\n案内文を準備する\n');
  // Link to another file: the host lists files; typing narrows the list.
  await target.click(); await easy.waitForTimeout(60); await key('End'); await key('Enter');
  await easy.locator('#simple-toolbar [data-format="link"]').click();
  await easy.locator('#link-text').fill('設計書');
  await easy.getByRole('radio', { name: 'ほかのファイル', exact: true }).click();
  const linkRequest = await expect.poll(() => posted(easy).then(m => m.find(x => x.type === 'linkTargets')?.id)).toBeTruthy().then(() => posted(easy)).then(m => m.find(x => x.type === 'linkTargets').id);
  await send(easy, { type: 'linkTargets', id: linkRequest, truncated: false, files: [{ label: 'docs/guide.md', href: './docs/guide.md' }, { label: '設計 書.md', href: './%E8%A8%AD%E8%A8%88%20%E6%9B%B8.md'.replace(/%E8%A8%AD%E8%A8%88/, '設計').replace('%E6%9B%B8', '書') }] });
  await expect(easy.locator('#link-files .choice')).toHaveCount(2);
  await easy.locator('#link-file-filter').fill('設計');
  await expect(easy.locator('#link-files .choice')).toHaveCount(1);
  await expect(easy.locator('#link-files-status')).toHaveText('2件中 1件を表示');
  await easy.locator('#link-files .choice').click();
  await easy.locator('#link-file-filter').press('Enter');
  await expect.poll(lastDraft).toContain('[設計書](./設計%20書.md)');
  // A web address: www. gains https://, unsafe schemes are refused, and IME Enter never submits.
  await key('End'); await key('Enter');
  await easy.locator('#simple-toolbar [data-format="link"]').click();
  // With nothing selected the words to show come first.
  await expect(easy.locator('#link-text')).toBeFocused();
  await easy.locator('#link-url').fill('javascript:alert(1)'); await easy.locator('#link-url').press('Enter');
  await expect(easy.locator('#link-error')).toHaveText('このアドレスはリンクにできません。https:// から始まるURLを入力してください。');
  await expect(easy.locator('#link-dialog')).toBeVisible();
  await easy.locator('#link-url').fill('www.example.com');
  await expect(easy.locator('#link-preview')).toHaveText('リンク先: https://www.example.com');
  const easyCdp = await easy.context().newCDPSession(easy);
  await easy.locator('#link-text').focus();
  await easyCdp.send('Input.imeSetComposition', { text: 'さんこう', selectionStart: 4, selectionEnd: 4 });
  await easy.locator('#link-form').evaluate(form => form.requestSubmit());
  await expect(easy.locator('#link-dialog')).toBeVisible();
  await easyCdp.send('Input.insertText', { text: '参考' });
  await expect(easy.locator('#link-text')).toHaveValue('参考');
  await easy.waitForTimeout(50);
  await easy.locator('#link-text').press('Enter');
  await expect.poll(lastDraft).toContain('[参考](https://www.example.com)');
  // Image: the host's file picker fills the path; the description becomes the alt text.
  await key('End'); await key('Enter');
  await easy.locator('#simple-toolbar [data-format="image"]').click();
  await expect(easy.locator('#image-dialog')).toBeVisible();
  await expect(easy.locator('#image-choose')).toBeFocused();
  await easy.locator('#image-apply').click();
  await expect(easy.locator('#image-status')).toHaveText('画像を選ぶか、パスまたはURLを入力してください。');
  await easy.locator('#image-choose').click();
  await expect(easy.locator('#image-choose')).toBeDisabled();
  const pick = (await posted(easy)).filter(m => m.type === 'pickImage').at(-1).id;
  await send(easy, { type: 'imagePicked', id: pick, src: './images/構成図.png', name: '構成図.png' });
  await expect(easy.locator('#image-src')).toHaveValue('./images/構成図.png');
  await expect(easy.locator('#image-alt')).toBeFocused();
  await easy.locator('#image-alt').fill('システム構成図'); await easy.locator('#image-alt').press('Enter');
  await expect.poll(lastDraft).toContain('![システム構成図](./images/構成図.png)');
  // A pasted image is saved by the host first, then only fills in the path.
  await easy.locator('#simple-toolbar [data-format="image"]').click();
  await easy.locator('#image-dialog').evaluate(dialog => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
    const data = new DataTransfer(); data.items.add(new File([png], 'clip.png', { type: 'image/png' }));
    dialog.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => posted(easy).then(m => m.filter(x => x.type === 'pasteImage').length)).toBe(1);
  await expect(easy.locator('#image-status')).toHaveText('画像を保存しています…');
  const upload = (await posted(easy)).find(m => m.type === 'pasteImage');
  expect(upload.data).toMatch(/^iVBOR/);
  await send(easy, { type: 'imageSaved', id: upload.id, src: './.markdown-lens-images/clip.png' });
  await expect(easy.locator('#image-src')).toHaveValue('./.markdown-lens-images/clip.png');
  await easy.locator('#image-cancel').click();
  await expect(easy.locator('#image-dialog')).toBeHidden();
  expect(await lastDraft()).not.toContain('clip.png');
  // A new empty line stays quiet: the only hint is in an empty document.
  await easy.waitForTimeout(60); await key('End'); await key('Enter');
  const emptyLines = await easy.locator('.ProseMirror p').evaluateAll(ps => ps.filter(p => !p.textContent).map(p => getComputedStyle(p, '::before').content));
  expect(emptyLines.length).toBeGreaterThan(0); expect([...new Set(emptyLines)]).toEqual(['none']);
  // The MD view hides the bar; an empty document always shows where to start.
  await easy.locator('#toggle-source').click();
  await expect(easy.locator('#simple-toolbar')).toBeHidden();
  await easy.locator('#mode-edit').click();
  await expect(easy.locator('#simple-toolbar')).toBeVisible();
  expect(easyErrors).toEqual([]);
  const blank = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await blank.goto(await page('ja'));
  await expect.poll(() => posted(blank).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  await send(blank, { type: 'update', state: state('', '') });
  await expect(blank.locator('.ProseMirror p.empty-document')).toHaveAttribute('data-placeholder', 'ここに入力して書き始めます');
  const emptyHint = () => blank.locator('.ProseMirror p').first().evaluate(el => getComputedStyle(el, '::before').content);
  expect(await emptyHint()).toBe('"ここに入力して書き始めます"');
  // Hidden while an IME composes, so it never overlaps the candidates.
  await blank.locator('.ProseMirror').click();
  const blankCdp = await blank.context().newCDPSession(blank);
  await blankCdp.send('Input.imeSetComposition', { text: 'あ', selectionStart: 1, selectionEnd: 1 });
  await expect.poll(() => blank.locator('.ProseMirror').evaluate(el => el.classList.contains('composing'))).toBe(true);
  expect(await emptyHint()).toBe('none');
  await blankCdp.send('Input.insertText', { text: '' });
  await blank.close();
  // Accessibility of the bar, its menus and both dialogs.
  const easyAudit = await browser.newContext({ bypassCSP: true, viewport: { width: 1100, height: 900 } });
  const ea = await easyAudit.newPage();
  await ea.goto(await page('ja'));
  await expect.poll(() => posted(ea).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  await send(ea, { type: 'update', state: state(minutes, minutes, { settings: off }) });
  await expect(ea.locator('#simple-toolbar')).toBeVisible();
  await ea.addScriptTag({ path: resolve('node_modules/axe-core/axe.min.js') });
  const easyScan = async label => {
    const { violations, passed } = await ea.evaluate(async () => {
      const run = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] });
      return { passed: run.passes.length, violations: run.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 5) })) };
    });
    expect(violations, label).toEqual([]);
    console.log(`axe: ${label} — ${passed} rules passed, no serious or critical violations`);
  };
  await easyScan('editing toolbar');
  await ea.locator('.ProseMirror p', { hasText: 'リリースは' }).click();
  await ea.locator('#simple-block').click(); await easyScan('text style menu'); await ea.keyboard.press('Escape');
  await ea.locator('#simple-table').click(); await easyScan('table size grid'); await ea.keyboard.press('Escape');
  await ea.locator('#simple-toolbar [data-format="link"]').click(); await ea.getByRole('radio', { name: 'この文書の見出し', exact: true }).click();
  await easyScan('link dialog with headings'); await ea.keyboard.press('Escape');
  await ea.locator('#simple-toolbar [data-format="image"]').click(); await easyScan('image dialog'); await ea.keyboard.press('Escape');
  const easyTree = await ea.locator('#simple-toolbar').ariaSnapshot();
  for (const expected of [/toolbar "編集ツールバー"/, /button "文字の種類 本文"/, /button "太字"/, /group "挿入"/, /button "表を挿入"/, /button "番号付きリスト"/]) expect(easyTree, 'editing toolbar accessibility tree').toMatch(expected);
  await expect(ea.locator('#simple-toolbar [data-format="bold"]')).toHaveAttribute('aria-pressed', 'false');
  await easyAudit.close();
  // Narrow windows: the bar wraps instead of scrolling sideways, and panels move below it.
  for (const width of [360, 320]) {
    await easy.setViewportSize({ width, height: 700 });
    await easy.waitForTimeout(300);
    await expect.poll(() => easy.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), { message: `no horizontal scroll with the toolbar at ${width}px` }).toBe(false);
    const header = await easy.locator('header.toolbar').evaluate(el => Math.round(el.getBoundingClientRect().height));
    expect(await easy.evaluate(() => document.documentElement.style.getPropertyValue('--header-height'))).toBe(`${header}px`);
  }
  await easy.locator('#simple-toolbar [data-format="link"]').click();
  await expect.poll(() => easy.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  const dialogBox = await easy.locator('#link-dialog').boundingBox();
  expect(dialogBox.x).toBeGreaterThanOrEqual(0); expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(321);
  await easy.keyboard.press('Escape');
  await easy.close();

  // Edge cases from review: tables inside tables, relative links, Escape with the bar pinned, mixed styles.
  // Each starts from a freshly opened document; an unsaved draft would rightly hold off a host update.
  const edgeErrors = []; let edge;
  const edgeDraft = () => posted(edge).then(m => m.filter(x => x.type === 'draft').at(-1)?.text ?? '');
  const load = async markdown => {
    await edge?.close();
    edge = await browser.newPage({ viewport: { width: 1100, height: 800 } }); edge.on('pageerror', e => edgeErrors.push(e.message));
    await edge.goto(await page('ja'));
    await expect.poll(() => posted(edge).then(m => m.some(x => x.type === 'ready'))).toBe(true);
    await send(edge, { type: 'update', state: state(markdown, markdown, { settings: off }) });
    await expect(edge.locator('.ProseMirror')).toBeVisible();
  };
  // A table chosen inside a table goes after it, whole, with the cursor in the new header row.
  await load('| a | b |\n| --- | --- |\n| 1 | 2 |\n');
  await edge.locator('.ProseMirror td').first().click(); await edge.waitForTimeout(60);
  await edge.locator('#simple-table').click(); await edge.keyboard.press('Enter'); await edge.waitForTimeout(60);
  await edge.keyboard.type('X');
  await expect.poll(edgeDraft).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |\n\n| X |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n');
  // A relative link without ./ can be renamed, and keeps its destination.
  await load('See [Guide](docs/guide.md) now.\n');
  await edge.locator('.ProseMirror a').click(); await edge.waitForTimeout(60);
  await edge.locator('#simple-toolbar [data-format="link"]').click();
  await expect(edge.locator('#link-dialog')).toBeVisible();
  const request = (await posted(edge)).filter(m => m.type === 'linkTargets').at(-1);
  await send(edge, { type: 'linkTargets', id: request.id, files: [{ label: 'docs/guide.md', href: './docs/guide.md' }], truncated: false });
  await expect(edge.locator('#link-files input[value="./docs/guide.md"]')).toBeChecked();
  await edge.locator('#link-text').fill('The guide'); await edge.locator('#link-apply').click();
  await expect(edge.locator('#link-dialog')).toBeHidden();
  await expect.poll(edgeDraft).toBe('See [The guide](./docs/guide.md) now.\n');
  // A relative image path not in the file list stays as written.
  await load('See [shot](image.png) now.\n');
  await edge.locator('.ProseMirror a').click(); await edge.waitForTimeout(60);
  await edge.locator('#simple-toolbar [data-format="link"]').click();
  const request2 = (await posted(edge)).filter(m => m.type === 'linkTargets').at(-1);
  await send(edge, { type: 'linkTargets', id: request2.id, files: [], truncated: false });
  await expect(edge.locator('#link-url')).toHaveValue('image.png');
  await edge.locator('#link-text').fill('screenshot'); await edge.locator('#link-apply').click();
  await expect.poll(edgeDraft).toBe('See [screenshot](image.png) now.\n');
  // When the host cannot list files, the dialog says so instead of waiting forever.
  await load('Plain words.\n');
  await edge.locator('.ProseMirror p').click(); await edge.keyboard.press('End'); await edge.keyboard.press('Shift+Home');
  await edge.locator('#simple-toolbar [data-format="link"]').click();
  await edge.getByRole('radio', { name: 'ほかのファイル', exact: true }).click();
  const request3 = (await posted(edge)).filter(m => m.type === 'linkTargets').at(-1);
  await send(edge, { type: 'linkTargets', id: request3.id, files: [], truncated: false, error: 'EACCES' });
  await expect(edge.locator('#link-files-status')).toHaveText('ファイルの一覧を読み込めませんでした。EACCES');
  // A typed heading with spaces becomes its anchor.
  await edge.getByRole('radio', { name: 'Webページ', exact: true }).click();
  await edge.locator('#link-url').fill('#Getting started'); await edge.locator('#link-apply').click();
  await expect.poll(edgeDraft).toBe('[Plain words.](#getting-started)\n');
  // Escape closes the dialog at once, even with the formatting bar pinned behind it.
  await load('word here\n');
  await edge.locator('.ProseMirror p').click(); await edge.keyboard.press('Alt+F10');
  await expect(edge.locator('#formatting')).toBeVisible();
  await edge.locator('#formatting [data-format="link"]').click();
  await expect(edge.locator('#link-dialog')).toBeVisible();
  await edge.keyboard.press('Escape');
  await expect(edge.locator('#link-dialog')).toBeHidden();
  // Words with mixed styles are linked as they are; the text field explains why it cannot change them.
  await load('see **bold** here\n');
  await edge.locator('.ProseMirror p').click(); await edge.keyboard.press('End'); await edge.keyboard.press('Shift+Home');
  await edge.locator('#simple-toolbar [data-format="link"]').click();
  await expect(edge.locator('#link-text')).toBeDisabled();
  await expect(edge.locator('#link-text-help')).toBeVisible();
  await edge.locator('#link-url').fill('https://example.com'); await edge.locator('#link-apply').click();
  await expect.poll(edgeDraft).toBe('[see **bold** here](https://example.com)\n');
  // Pointing at a table shows its tools without moving it, so overlays such as "show more" stay on their cell.
  await load(`Before.\n\n| a | b |\n| --- | --- |\n| 1 | ${Array.from({ length: 8 }, (_, i) => `line ${i + 1}`).join('<br>')} |\n| 2 | 3 |\n\nAfter.\n`);
  const tableTools = edge.locator('.quick-table-tools'), more = edge.locator('.quick-table-more-button');
  const tableTop = async () => (await edge.locator('.quick-table table').boundingBox()).y;
  const moreOffset = async () => (await edge.locator('.quick-table td').nth(1).boundingBox()).y - (await more.boundingBox()).y;
  await edge.mouse.move(5, 5);
  await expect(tableTools).toBeHidden(); await expect(more).toBeVisible();
  const restingTop = await tableTop(), restingOffset = await moreOffset(), restingAfter = (await edge.getByText('After.').boundingBox()).y;
  await edge.locator('.quick-table th').first().hover();
  await expect(tableTools).toBeVisible();
  expect(await tableTop()).toBe(restingTop);
  expect(await moreOffset()).toBe(restingOffset);
  expect((await edge.getByText('After.').boundingBox()).y).toBe(restingAfter);
  // The reserved row stays one line in a narrow window, instead of leaving a tall empty band above every table.
  const wideRow = (await tableTools.boundingBox()).height;
  await edge.setViewportSize({ width: 420, height: 800 }); await edge.mouse.move(5, 5);
  await expect.poll(async () => (await tableTools.boundingBox()).height).toBe(wideRow);
  const narrowTop = await tableTop();
  await edge.locator('.quick-table th').first().hover();
  await expect(tableTools).toBeVisible();
  expect(await tableTop()).toBe(narrowTop);
  await expect(tableTools.getByRole('button', { name: '長いセルをすべて展開' })).toBeAttached();
  // A changed table's bar runs beside the table alone, not beside the empty rows kept for its tools, and grows with it.
  const reviewTable = `Before.\n\n| a | b |\n| --- | --- |\n| 1 | ${Array.from({ length: 8 }, (_, i) => `line ${i + 1}`).join('<br>')} |\n| 2 | 3 |\n\nAfter.\n`;
  await load(reviewTable);
  await send(edge, { type: 'update', state: state(reviewTable, reviewTable.replace('| 2 | 3 |', '| 2 | 30 |'), { settings: off }) });
  const changedTable = edge.locator('.quick-table.inline-changed-block');
  await expect(changedTable).toBeVisible();
  // Its change card sits right above the row kept for the table's tools, with no margin of its own in between.
  expect(await changedTable.evaluate(frame => frame.querySelector('.tableWrapper').getBoundingClientRect().top - frame.previousElementSibling.getBoundingClientRect().bottom
    - frame.querySelector('.quick-table-tools').getBoundingClientRect().height)).toBeLessThan(5);
  const changeBar = () => changedTable.evaluate(frame => {
    const bar = getComputedStyle(frame, '::after'), box = frame.getBoundingClientRect(), table = frame.querySelector('.tableWrapper').getBoundingClientRect();
    return { top: Math.abs(Math.round(box.top + parseFloat(bar.top) - table.top)), height: Math.abs(Math.round(parseFloat(bar.height) - table.height)), border: getComputedStyle(frame).borderLeftColor };
  });
  const besideTable = { top: 0, height: 0, border: 'rgba(0, 0, 0, 0)' };
  await expect.poll(changeBar).toEqual(besideTable);
  await changedTable.locator('th').first().hover();
  await changedTable.getByRole('button', { name: '長いセルをすべて展開' }).click();
  await expect.poll(changeBar).toEqual(besideTable);
  // Moving to a change centres it with what it changed; one taller than the room starts just below the header, not under the review bar.
  const filler = Array.from({ length: 12 }, (_, i) => `Filler paragraph ${i + 1}.`).join('\n\n');
  const code = word => '```\n' + Array.from({ length: 60 }, (_, i) => `${word} ${i + 1}`).join('\n') + '\n```';
  const navBefore = `Intro.\n\n${filler}\n\nShort change.\n\n${filler}\n\n${code('old')}\n\n${filler}\n`;
  await load(navBefore); await edge.emulateMedia({ reducedMotion: 'reduce' });
  await send(edge, { type: 'update', state: state(navBefore, navBefore.replace('Short change.', 'Short change, edited.').replace(code('old'), code('new')), { settings: off }) });
  await expect(edge.locator('.inline-review')).toHaveCount(2);
  const shown = () => edge.evaluate(() => {
    const card = document.querySelector('.inline-review.active'); let last = card;
    while (last.nextElementSibling?.classList.contains('inline-changed-block')) last = last.nextElementSibling;
    return { top: card.getBoundingClientRect().top, bottom: last.getBoundingClientRect().bottom,
      header: document.querySelector('header').getBoundingClientRect().bottom, bar: document.querySelector('#review-actions').getBoundingClientRect().top };
  });
  // The first change starts selected, so "next" goes to the tall code block and then wraps to the short paragraph.
  await edge.locator('#next').click();
  await expect(edge.locator('.inline-review.active + *')).toContainText('new 1');
  let view = await shown();
  expect(view.bottom - view.top).toBeGreaterThan(view.bar - view.header);
  expect(Math.round(view.top - view.header)).toBe(12);
  await edge.locator('#next').click();
  await expect(edge.locator('.inline-review.active + *')).toContainText('edited');
  view = await shown();
  expect(view.top).toBeGreaterThan(view.header); expect(view.bottom).toBeLessThan(view.bar);
  // Every changed block shows its bar in the same column: framed blocks colour their own edge, quotes and alerts keep theirs.
  const framed = 'Para a.\n\n> quote a\n\n> [!WARNING]\n> warn a\n\n```js\nconst a = 1;\n```\n\n$$\nx^2\n$$\n\n<div>html a</div>\n';
  const framedAfter = framed.replace('Para a.', 'Para b.').replace('quote a', 'quote b').replace('warn a', 'warn b').replace('const a = 1;', 'const a = 2;').replace('x^2', 'y^2').replace('html a', 'html b');
  await load(framed);
  await send(edge, { type: 'update', state: state(framed, framedAfter, { settings: off }) });
  await expect(edge.locator('.inline-changed-block')).toHaveCount(6);
  const changeBars = await edge.evaluate(() => [...document.querySelectorAll('.inline-changed-block')].map(block => {
    const style = getComputedStyle(block), after = getComputedStyle(block, '::after'), box = block.getBoundingClientRect();
    const own = after.content === 'none' || after.content === 'normal';
    return { x: Math.round(own ? box.left : box.left + parseFloat(style.borderLeftWidth) + parseFloat(after.left)), color: own ? style.borderLeftColor : after.backgroundColor, edge: style.borderLeftColor };
  }));
  expect(changeBars[0].color).not.toBe('rgba(0, 0, 0, 0)');
  expect(changeBars.map(bar => [bar.x, bar.color])).toEqual(changeBars.map(() => [changeBars[0].x, changeBars[0].color]));
  expect(changeBars[2].edge).toBe('rgb(210, 153, 34)');
  // The header row of a changed code block still reaches the frame's edge.
  expect(await edge.locator('.rich-code.inline-changed-block').evaluate(frame => Math.round(frame.querySelector('.code-tools').getBoundingClientRect().left - frame.getBoundingClientRect().left))).toBe(2);
  expect(edgeErrors).toEqual([]);
  await edge.close();

  // English UI.
  const en = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const enErrors = []; en.on('pageerror', e => enErrors.push(e.message));
  await en.goto(await page('en'));
  await expect.poll(() => posted(en).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  await send(en, { type: 'update', state: state(before, after) });
  await expect(en.locator('#counter')).toHaveText('1 unreviewed');
  await expect(en.locator('.ProseMirror [data-alert="warning"]')).toHaveText('Warning');
  await expect(en.locator('#reviewed span')).toHaveText('Review all');
  await expect(en.locator('html')).toHaveAttribute('lang', 'en');
  await expect(en.locator('#simple-toolbar')).toHaveAccessibleName('Editing toolbar');
  await expect(en.locator('#toggle-toolbar')).toHaveAttribute('aria-label', 'Show toolbar');
  await expect(en.locator('#simple-block-label')).toHaveText('Paragraph');
  await en.locator('#simple-block').click();
  await expect(en.locator('#simple-block-menu [role="menuitemradio"]')).toHaveText(['Large heading', 'Medium heading', 'Small heading', 'Paragraph', 'Code block']);
  await en.keyboard.press('Escape');
  await expect(en.locator('#simple-toolbar').getByRole('button', { name: 'Numbered list', exact: true })).toBeVisible();
  await expect(en.locator('#simple-toolbar').getByRole('button', { name: 'Insert table', exact: true })).toBeVisible();
  await expect(en.locator('#link-apply-label')).toHaveText('Add');
  await expect(en.locator('#image-apply-label')).toHaveText('Insert');
  expect(enErrors).toEqual([]);
  if (process.env.MARKDOWN_REVIEW_SCREENSHOTS) {
    const shot = await browser.newPage({ viewport: { width: 900, height: 820 }, deviceScaleFactor: 2 });
    await shot.goto(await page('ja'));
    // VS Code's default dark theme, as the README images show it.
    await shot.evaluate(() => {
      document.body.classList.replace('vscode-light', 'vscode-dark');
      document.documentElement.style.cssText += ';--vscode-editor-background:#1f1f1f;--vscode-editor-foreground:#cccccc;--vscode-descriptionForeground:#9d9d9d;--vscode-panel-border:#2b2b2b;--vscode-focusBorder:#0078d4;--vscode-editorWidget-background:#202020;--vscode-input-background:#313131;--vscode-input-border:#3c3c3c;--vscode-textLink-foreground:#4daafc';
    });
    await expect.poll(() => posted(shot).then(m => m.some(x => x.type === 'ready'))).toBe(true);
    await send(shot, { type: 'update', state: state(before, after) });
    await expect(shot.locator('.ProseMirror .katex')).toHaveCount(2);
    await shot.waitForTimeout(500);
    await shot.screenshot({ path: join(process.env.MARKDOWN_REVIEW_SCREENSHOTS, 'syntax-preview.png') });
    // The editing toolbar with a tooltip, and the link dialog.
    const notes = '# 議事録\n\n日時：12月8日 10:00〜11:00\n\n## 決まったこと\n\n- リリースは12月15日\n- 案内文を準備する\n\n## 宿題\n\n';
    await shot.setViewportSize({ width: 900, height: 560 });
    await send(shot, { type: 'update', state: state(notes, notes, { name: '議事録.md', settings: { math: true, maxBytes: 524288, toolbar: true } }) });
    await expect(shot.locator('#simple-toolbar')).toBeVisible();
    await shot.locator('.ProseMirror h2', { hasText: '宿題' }).click(); await shot.waitForTimeout(60);
    await shot.keyboard.press('End'); await shot.waitForTimeout(60); await shot.keyboard.press('Enter'); await shot.waitForTimeout(60);
    await shot.locator('#simple-toolbar [data-format="number"]').hover(); await expect(shot.locator('.ui-tooltip')).toBeVisible();
    await shot.waitForTimeout(200);
    await shot.screenshot({ path: join(process.env.MARKDOWN_REVIEW_SCREENSHOTS, 'toolbar.png') });
    await shot.mouse.move(450, 500);
    await shot.locator('.ProseMirror li p', { hasText: '案内文' }).click(); await shot.waitForTimeout(60);
    await shot.keyboard.press('End'); await shot.waitForTimeout(60); await shot.keyboard.press('Shift+Home'); await shot.waitForTimeout(60);
    await shot.locator('#simple-toolbar [data-format="link"]').click();
    await shot.getByRole('radio', { name: 'この文書の見出し', exact: true }).click();
    await shot.locator('#link-headings .choice').nth(1).click(); await shot.locator('#link-apply').focus(); await shot.waitForTimeout(200);
    await shot.screenshot({ path: join(process.env.MARKDOWN_REVIEW_SCREENSHOTS, 'toolbar-link.png') });
  }
  // Narrow windows: with every comparison (text, table, diagram) open and only the changes shown,
  // the page never scrolls sideways.
  const narrowBefore = '# 手順\n\n認証後、データを取得する。\n\n```mermaid\nflowchart LR\nA[認証] --> D[(DB)]\n```\n\n| 設定 | 値 |\n| --- | --- |\n| 保持期間 | 30秒 |\n| 再試行 | 3回 |\n';
  const narrowAfter = narrowBefore.replace('認証後、', '認証後、キャッシュを経由して').replace('A[認証] --> D[(DB)]', 'A[認証] --> C[キャッシュ]\nC --> D[(DB)]').replace('30秒', '60秒');
  const narrow = await browser.newPage({ viewport: { width: 1280, height: 960 } });
  await narrow.goto(await page('ja'));
  await expect.poll(() => posted(narrow).then(m => m.some(x => x.type === 'ready'))).toBe(true);
  await send(narrow, { type: 'update', state: state(narrowBefore, narrowAfter) });
  await expect(narrow.locator('.inline-before > summary').first()).toBeVisible();
  for (const summary of await narrow.locator('.inline-before > summary').all()) { await summary.click(); await narrow.waitForTimeout(400); }
  for (const width of [360, 320]) {
    await narrow.setViewportSize({ width, height: 800 });
    await narrow.waitForTimeout(500);
    await expect.poll(() => narrow.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), { message: `no horizontal scroll at ${width}px` }).toBe(false);
  }
  await narrow.close();
  console.log('Webview browser checks passed');
} finally { await browser.close(); }
