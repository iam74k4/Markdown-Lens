import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anchorSlugs, filterTargets, markdownHref, normalizeLinkInput } from '../src/link-targets';
import { importImageFile, savePastedImage } from '../src/pasted-image';
import { headingAnchors } from '../src/links';
import { parseRichMarkdown, serializeRichMarkdown, richSchema } from '../src/rich-markdown';

const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('file links stay readable and never break the Markdown destination', () => {
  assert.equal(markdownHref('docs/guide.md'), './docs/guide.md');
  assert.equal(markdownHref('../設計 書.md'), '../設計%20書.md');
  assert.equal(markdownHref('notes/a(1)#b?.md'), './notes/a%281%29%23b%3F.md');
  assert.equal(markdownHref('./x/./y.md'), './x/y.md');
  // What the dialogs write is saved verbatim and parses back to the same file.
  const model = parseRichMarkdown('段落\n');
  const href = markdownHref('資料/議事録 (12月).md');
  const paragraph = richSchema.nodes.paragraph.create(null, [
    richSchema.text('議事録', [richSchema.marks.link.create({ href })]),
    richSchema.nodes.image.create({ src: './images/構成図.png', alt: 'システム構成図' }),
  ]);
  const saved = serializeRichMarkdown(model, richSchema.nodes.doc.create(null, paragraph));
  assert.equal(saved, '[議事録](./資料/議事録%20%2812月%29.md)![システム構成図](./images/構成図.png)\n');
  let parsed = '';
  parseRichMarkdown(saved).doc.descendants(node => { const mark = node.marks.find(m => m.type.name === 'link'); if (mark) parsed = mark.attrs.href; });
  assert.equal(decodeURIComponent(parsed), './資料/議事録 (12月).md');
});

test('heading choices use the same anchors as link checking', () => {
  const markdown = '# 議事録\n\n## 決まったこと\n\n## 決まったこと\n\n## Q&A 2026\n';
  const slugs = anchorSlugs(['議事録', '決まったこと', '決まったこと', 'Q&A 2026']);
  assert.deepEqual(slugs, ['議事録', '決まったこと', '決まったこと-1', 'qa-2026']);
  const known = headingAnchors(markdown);
  for (const slug of slugs) assert.ok(known.has(slug), slug);
});

test('typed web addresses become safe links or are refused', () => {
  assert.equal(normalizeLinkInput('  https://example.com/a b '), 'https://example.com/a%20b');
  assert.equal(normalizeLinkInput('www.example.com/path'), 'https://www.example.com/path');
  assert.equal(normalizeLinkInput('team@example.com'), 'mailto:team@example.com');
  assert.equal(normalizeLinkInput('#決まったこと'), '#決まったこと');
  // A heading typed with spaces becomes its anchor; a space would end the Markdown destination.
  assert.equal(normalizeLinkInput('#Getting started'), '#getting-started');
  assert.equal(normalizeLinkInput('./guide.md'), './guide.md');
  for (const bad of ['', '   ', 'javascript:alert(1)', 'command:workbench.action.reloadWindow', 'data:text/html,x', 'example', 'https://a\nb']) assert.equal(normalizeLinkInput(bad), undefined, bad);
});

test('file filtering matches every typed word, ignoring case', () => {
  const files = [{ label: 'docs/Guide.md' }, { label: 'docs/設計 書.md' }, { label: 'README.md' }];
  assert.deepEqual(filterTargets(files, 'docs guide').map(f => f.label), ['docs/Guide.md']);
  assert.deepEqual(filterTargets(files, '設計').map(f => f.label), ['docs/設計 書.md']);
  assert.equal(filterTargets(files, '').length, 3);
  assert.equal(filterTargets(files, '', 2).length, 2);
});

test('a chosen image inside the workspace is linked where it is', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-pick-'));
  try {
    await mkdir(join(dir, 'docs')); await mkdir(join(dir, 'images'));
    await writeFile(join(dir, 'images', '構成 図.png'), png);
    const src = await importImageFile(join(dir, 'docs', 'a.md'), [dir], join(dir, 'images', '構成 図.png'));
    assert.equal(src, '../images/構成%20図.png');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a chosen image from outside is copied beside the document under its own name', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-pick-'));
  const outside = await mkdtemp(join(tmpdir(), 'lens-outside-'));
  try {
    await mkdir(join(dir, 'docs'));
    await writeFile(join(outside, 'スクリーン ショット 1.png'), png);
    const document = join(dir, 'docs', 'a.md');
    const first = await importImageFile(document, [dir], join(outside, 'スクリーン ショット 1.png'), 'assets');
    assert.equal(first, './assets/スクリーン-ショット-1.png');
    assert.deepEqual(await readFile(join(dir, 'docs', 'assets', 'スクリーン-ショット-1.png')), png);
    // Never overwrites: a second copy gets a number.
    assert.equal(await importImageFile(document, [dir], join(outside, 'スクリーン ショット 1.png'), 'assets'), './assets/スクリーン-ショット-1-2.png');
    // The content decides, not the extension.
    await writeFile(join(outside, 'fake.png'), 'not an image');
    await assert.rejects(importImageFile(document, [dir], join(outside, 'fake.png')));
    await writeFile(join(outside, 'large.png'), Buffer.concat([png, Buffer.alloc(10 * 1024 * 1024)]));
    await assert.rejects(importImageFile(document, [dir], join(outside, 'large.png')), /10MB/);
    // The picker offers SVG for workspace images; one from outside is refused with a reason, not a format error.
    await writeFile(join(outside, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await assert.rejects(importImageFile(document, [dir], join(outside, 'logo.svg')), /SVG/);
    await writeFile(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    assert.equal(await importImageFile(document, [dir], join(dir, 'logo.svg')), '../logo.svg');
  } finally { await rm(dir, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
});

test('a link into the workspace that points outside is copied, not linked', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-pick-'));
  const outside = await mkdtemp(join(tmpdir(), 'lens-outside-'));
  try {
    await writeFile(join(outside, 'secret.png'), png);
    await symlink(join(outside, 'secret.png'), join(dir, 'linked.png'));
    const src = await importImageFile(join(dir, 'a.md'), [dir], join(dir, 'linked.png'), 'img');
    assert.equal(src, './img/secret.png');
  } finally { await rm(dir, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
});

test('pasted image names stay encoded for folders with spaces', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-paste-'));
  try {
    const src = await savePastedImage(join(dir, 'a.md'), [dir], png.toString('base64'), 'my shots');
    assert.match(src, /^\.\/my%20shots\/[0-9a-f-]+\.png$/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
