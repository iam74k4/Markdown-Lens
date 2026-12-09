import type { Node as PMNode } from 'prosemirror-model';
import type { Selection } from 'prosemirror-state';
import type { RichEditor } from './rich-editor';
import { filterTargets, normalizeLinkInput } from './link-targets';
import { t } from './i18n';

type FileTarget = { label: string; href: string };
export type DialogMessage =
  | { type: 'linkTargets'; id: string; files: FileTarget[]; truncated: boolean; error?: string }
  | { type: 'imagePicked'; id: string; src?: string; name?: string; error?: string; cancelled?: boolean };

/**
 * Link and image dialogs. They describe destinations in plain words (Web page,
 * a heading here, another file) and write the Markdown, so nobody needs to know
 * `[text](url)` or `![alt](path)`.
 */
export function insertDialogs(options: {
  editor: () => RichEditor | undefined;
  post: (message: unknown) => void;
  feedback: (text: string, error?: boolean) => void;
  /** Saves a dropped or pasted image beside the document; resolves to its relative path. */
  saveImage: (file: File) => Promise<string>;
}) {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
  const linkDialog = $<HTMLDialogElement>('link-dialog'), imageDialog = $<HTMLDialogElement>('image-dialog');
  const linkText = $<HTMLInputElement>('link-text'), linkUrl = $<HTMLInputElement>('link-url'), fileFilter = $<HTMLInputElement>('link-file-filter');
  const imageSrc = $<HTMLInputElement>('image-src'), imageAlt = $<HTMLInputElement>('image-alt'), imageStatus = $('image-status');
  let opened: { doc: PMNode; selection: Selection } | undefined;
  let files: FileTarget[] | undefined, filesRequest = '', pickRequest = '', wantedFile = '', originalHref = '', composing = false, uploading = false, imageSession = 0;
  /** `docs/a.md` and `./docs/a.md` name the same file. */
  const sameFile = (a: string, b: string) => !!a && !!b && a.replace(/^\.\//, '') === b.replace(/^\.\//, '');

  /* The document and selection a dialog was opened for; a reload in between cancels the edit. */
  function remember() {
    const view = options.editor()?.view;
    opened = view ? { doc: view.state.doc, selection: view.state.selection } : undefined;
  }
  function unchanged(): boolean {
    const view = options.editor()?.view;
    return !!view && !!opened && view.state.doc === opened.doc && view.state.selection.eq(opened.selection);
  }
  function finish(dialog: HTMLDialogElement) { dialog.close(); }
  for (const dialog of [linkDialog, imageDialog]) {
    // Enter that confirms an IME candidate must not submit the form.
    dialog.addEventListener('compositionstart', () => { composing = true; });
    dialog.addEventListener('compositionend', () => { setTimeout(() => { composing = false; }, 0); });
    dialog.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.isComposing || composing || event.keyCode === 229)) event.preventDefault(); });
    dialog.addEventListener('close', () => {
      opened = undefined; composing = false;
      const editor = options.editor();
      if (editor && !editor.view.dom.closest('[hidden]')) editor.view.focus();
    });
  }
  const error = (id: string, text = '') => { const node = $(id); node.textContent = text; node.hidden = !text; };

  /* ---------- Link ---------- */
  const kind = () => (linkDialog.querySelector<HTMLInputElement>('input[name="link-kind"]:checked')?.value ?? 'web') as 'web' | 'heading' | 'file';
  function setKind(value: 'web' | 'heading' | 'file') {
    linkDialog.querySelector<HTMLInputElement>(`input[name="link-kind"][value="${value}"]`)!.checked = true;
    showKind();
  }
  function showKind() {
    const current = kind();
    for (const name of ['web', 'heading', 'file']) $(`link-panel-${name}`).hidden = name !== current;
    if (current === 'file' && !files) requestFiles();
    error('link-error'); preview();
  }
  function choice(name: string, value: string, label: string, detail = '', checked = false, level = 0) {
    const item = document.createElement('label'); item.className = 'choice'; if (level) item.dataset.level = String(level);
    const input = document.createElement('input'); input.type = 'radio'; input.name = name; input.value = value; input.checked = checked;
    const text = document.createElement('span'); text.textContent = label;
    item.append(input, text);
    if (detail) { const small = document.createElement('small'); small.textContent = detail; item.append(small); }
    return item;
  }
  function renderHeadings(current?: string) {
    const list = $('link-headings'), targets = options.editor()?.headingTargets ?? [];
    list.replaceChildren(...targets.map(target => choice('link-heading', target.href, target.title, '', target.href === current, Math.min(target.level, 4))));
    $('link-headings-empty').hidden = targets.length > 0;
    return targets.some(target => target.href === current);
  }
  function requestFiles() {
    filesRequest = crypto.randomUUID();
    $('link-files-status').textContent = t('ファイルを探しています…');
    options.post({ type: 'linkTargets', id: filesRequest });
  }
  function renderFiles() {
    const list = $('link-files'), status = $('link-files-status');
    if (!files) return;
    const selected = list.querySelector<HTMLInputElement>('input:checked')?.value ?? wantedFile;
    const shown = filterTargets(files, fileFilter.value);
    list.replaceChildren(...shown.map(file => choice('link-file', file.href, file.label.split('/').pop()!, file.label.includes('/') ? file.label : '', sameFile(file.href, selected))));
    status.textContent = !files.length ? t('ほかのMarkdownファイルが見つかりません。') : !shown.length ? t('一致するファイルがありません。') : shown.length < files.length ? t('{0}件中 {1}件を表示', files.length, shown.length) : '';
  }
  function destination(): string | undefined {
    const current = kind();
    // A destination already in the document (such as docs/a.md) is kept as written.
    if (current === 'web') return originalHref && linkUrl.value.trim() === originalHref ? originalHref : normalizeLinkInput(linkUrl.value);
    return linkDialog.querySelector<HTMLInputElement>(`input[name="${current === 'heading' ? 'link-heading' : 'link-file'}"]:checked`)?.value;
  }
  function preview() {
    const href = destination();
    $('link-preview').textContent = href ? t('リンク先: {0}', href) : '';
  }
  function openLink() {
    const editor = options.editor(); if (!editor) return;
    const context = editor.linkContext(); remember();
    files = undefined; wantedFile = ''; fileFilter.value = ''; $('link-files').replaceChildren(); $('link-files-status').textContent = '';
    linkText.value = context.text; linkText.disabled = !context.textEditable; $('link-text-help').hidden = context.textEditable;
    linkUrl.value = '';
    const href = context.href ?? ''; originalHref = href;
    let start: 'web' | 'heading' | 'file' = 'web';
    if (href.startsWith('#') && renderHeadings(href)) start = 'heading';
    else {
      renderHeadings();
      // Paths without a scheme (./a.md, ../a.md, docs/a.md) are files; the rest are addresses.
      if (href && !href.startsWith('#') && !href.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(href)) { start = 'file'; wantedFile = href; } else linkUrl.value = href;
    }
    $('link-title').textContent = href ? t('リンクを編集') : t('リンクを追加');
    $('link-apply-label').textContent = href ? t('更新') : t('追加する');
    $('link-remove').hidden = !href;
    error('link-error'); setKind(start);
    linkDialog.showModal();
    (context.textEditable && !context.text ? linkText : start === 'web' ? linkUrl : start === 'file' ? fileFilter : linkDialog.querySelector<HTMLInputElement>('input[name="link-heading"]:checked') ?? linkText).focus();
  }
  linkDialog.addEventListener('change', event => { if ((event.target as HTMLInputElement).name === 'link-kind') showKind(); else preview(); });
  linkUrl.addEventListener('input', preview);
  fileFilter.addEventListener('input', renderFiles);
  $('link-cancel').addEventListener('click', () => finish(linkDialog));
  $('link-remove').addEventListener('click', () => {
    if (!unchanged()) { finish(linkDialog); options.feedback(t('本文が更新されたため、リンクを変更しませんでした。もう一度お試しください。'), true); return; }
    finish(linkDialog);
    if (!options.editor()?.link('')) options.feedback(t('いまは編集できません。少し待ってからもう一度お試しください。'), true);
  });
  $('link-form').addEventListener('submit', event => {
    event.preventDefault();
    if (composing) return;
    const current = kind(), href = destination();
    if (!href) {
      error('link-error', current === 'web' ? (linkUrl.value.trim() ? t('このアドレスはリンクにできません。https:// から始まるURLを入力してください。') : t('アドレスを入力してください。')) : current === 'heading' ? t('リンク先の見出しを選んでください。') : t('リンク先のファイルを選んでください。'));
      (current === 'web' ? linkUrl : current === 'file' ? fileFilter : $('link-headings').querySelector('input') ?? linkText).focus();
      return;
    }
    if (!unchanged()) { finish(linkDialog); options.feedback(t('本文が更新されたため、リンクを追加しませんでした。もう一度お試しください。'), true); return; }
    // Without typed words, a heading or file link reads as its title.
    const chosen = linkDialog.querySelector<HTMLInputElement>('input[type="radio"]:checked:not([name="link-kind"])');
    const label = current === 'web' ? '' : chosen?.closest('label')?.querySelector('span')?.textContent ?? '';
    const text = linkText.disabled ? undefined : linkText.value.trim() || label || undefined;
    finish(linkDialog);
    if (!options.editor()?.link(href, text)) options.feedback(t('いまは編集できません。少し待ってからもう一度お試しください。'), true);
  });

  /* ---------- Image ---------- */
  function setStatus(text = '', isError = false) { imageStatus.textContent = text; imageStatus.classList.toggle('dialog-error', isError); }
  function busy(value: boolean) {
    uploading = value;
    for (const id of ['image-choose', 'image-apply']) $<HTMLButtonElement>(id).disabled = value;
    $('image-drop').setAttribute('aria-busy', String(value));
  }
  function openImage() {
    const editor = options.editor(); if (!editor) return;
    const current = editor.selectedImage; remember();
    imageSrc.value = current?.src ?? ''; imageAlt.value = current?.alt ?? '';
    pickRequest = ''; imageSession++; busy(false); setStatus();
    $('image-title').textContent = current ? t('画像を編集') : t('画像を挿入');
    $('image-apply-label').textContent = current ? t('更新') : t('挿入');
    imageDialog.showModal();
    (current ? imageAlt : $('image-choose')).focus();
  }
  $('image-choose').addEventListener('click', () => {
    if (uploading) return;
    pickRequest = crypto.randomUUID(); busy(true); setStatus(t('画像を選んでいます…'));
    options.post({ type: 'pickImage', id: pickRequest });
  });
  async function upload(file: File) {
    if (uploading) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { setStatus(t('PNG・JPEG・GIF・WebPの画像を選んでください。'), true); return; }
    if (file.size > 10 * 1024 * 1024) { setStatus(t('画像は10MB以下で選んでください。'), true); return; }
    // An upload that finishes after the dialog was closed or reopened belongs to nobody.
    const session = imageSession, current = () => imageDialog.open && session === imageSession;
    busy(true); setStatus(t('画像を保存しています…'));
    try {
      const src = await options.saveImage(file);
      if (!current()) return;
      imageSrc.value = src; setStatus(t('画像を保存しました。説明を書いて「{0}」を押します。', $('image-apply-label').textContent ?? '')); imageAlt.focus();
    } catch (reason) { if (current()) setStatus(reason instanceof Error ? reason.message : String(reason), true); }
    finally { if (session === imageSession) busy(false); }
  }
  const drop = $('image-drop');
  drop.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); drop.classList.add('dragging'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', event => {
    event.preventDefault(); drop.classList.remove('dragging');
    const file = event.dataTransfer?.files[0]; if (file) void upload(file);
  });
  imageDialog.addEventListener('paste', event => {
    const file = [...event.clipboardData?.items ?? []].find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
    if (!file) return;
    event.preventDefault(); void upload(file);
  });
  $('image-cancel').addEventListener('click', () => finish(imageDialog));
  $('image-form').addEventListener('submit', event => {
    event.preventDefault();
    if (composing || uploading) return;
    // Spaces would end the Markdown destination; keep everything else as typed.
    const src = imageSrc.value.trim().replace(/\s/g, '%20');
    if (!src) { setStatus(t('画像を選ぶか、パスまたはURLを入力してください。'), true); imageSrc.focus(); return; }
    if (!unchanged()) { finish(imageDialog); options.feedback(t('本文が更新されたため、画像を挿入しませんでした。もう一度お試しください。'), true); return; }
    const editor = options.editor();
    if (!editor?.view.editable || editor.composing) { setStatus(t('いまは編集できません。少し待ってからもう一度お試しください。'), true); return; }
    if (!editor.image(src, imageAlt.value.trim().replace(/[\r\n]+/g, ' '))) { setStatus(t('この画像は挿入できません。画像のパスまたは https:// のURLを入力してください。'), true); return; }
    finish(imageDialog);
  });

  return {
    open(kind: 'link' | 'image') { if (!linkDialog.open && !imageDialog.open) (kind === 'link' ? openLink : openImage)(); },
    close() { for (const dialog of [linkDialog, imageDialog]) if (dialog.open) dialog.close(); },
    /** Replies from the extension host for these dialogs. Returns true when the message was theirs. */
    receive(message: DialogMessage): boolean {
      if (message.type === 'linkTargets') {
        if (message.id !== filesRequest) return true;
        files = message.files; renderFiles();
        if (message.error) $('link-files-status').textContent = t('ファイルの一覧を読み込めませんでした。{0}', message.error);
        else if (message.truncated) $('link-files-status').textContent = t('ファイルが多いため、最初の{0}件だけを表示しています。', files.length);
        // A link to a file not in the list stays editable as an address.
        if (wantedFile && !files.some(file => sameFile(file.href, wantedFile)) && kind() === 'file') { linkUrl.value = wantedFile; setKind('web'); }
        wantedFile = ''; preview();
        return true;
      }
      if (message.type === 'imagePicked') {
        if (message.id !== pickRequest) return true;
        pickRequest = ''; busy(false);
        if (!imageDialog.open || message.cancelled) { setStatus(); return true; }
        if (message.error || !message.src) { setStatus(message.error ?? t('画像を読み込めませんでした。'), true); return true; }
        imageSrc.value = message.src;
        setStatus(t('「{0}」を選びました。説明を書いて「{1}」を押します。', message.name ?? message.src, $('image-apply-label').textContent ?? ''));
        imageAlt.focus();
        return true;
      }
      return false;
    },
  };
}
