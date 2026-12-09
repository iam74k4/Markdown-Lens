import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { t } from './i18n';
import { markdownHref } from './link-targets';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** A relative folder below the document; never absolute, never escaping with `..`. */
export function safeFolder(value: string): boolean {
  const parts = value.split(/[\\/]+/).filter(Boolean);
  return value.trim() !== '' && value.length <= 200 && !/^([/\\]|[a-z]:)/i.test(value) && parts.length > 0 && parts.every(part => part !== '..' && part !== '.' && !/[\0<>:"|?*]/.test(part));
}
export function decodeImage(data: unknown): { bytes: Buffer; extension: string } {
  if (typeof data !== 'string' || data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 || (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data))) throw new Error(t('画像はPNG・JPEG・GIF・WebP、10MB以下で貼り付けてください。'));
  return imageBytes(Buffer.from(data, 'base64'));
}
/** The file type from its first bytes, never from a name or a declared MIME type. */
function imageBytes(bytes: Buffer): { bytes: Buffer; extension: string } {
  const extension = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'png' : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'jpg' : /^GIF8[79]a/.test(bytes.subarray(0,6).toString('ascii')) ? 'gif' : bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP' ? 'webp' : '';
  if (!extension || bytes.length > MAX_IMAGE_BYTES) throw new Error(t('対応する画像データではありません。PNG・JPEG・GIF・WebPを使用してください。'));
  return { bytes, extension };
}
export async function savePastedImage(documentPath: string, roots: string[], data: unknown, folderName = '.markdown-lens-images'): Promise<string> {
  const { bytes, extension } = decodeImage(data);
  return writeImage(documentPath, roots, bytes, randomUUID(), extension, folderName);
}
async function workspaceCheck(documentPath: string, roots: string[]) {
  const parent = await realpath(dirname(documentPath));
  const allowed = await Promise.all(roots.map(root => realpath(root)));
  const inside = (path: string) => allowed.some(root => { const p = relative(root, path); return p !== '..' && !p.startsWith('..' + sep) && !isAbsolute(p); });
  return { parent, inside };
}
/** Write image bytes into the image folder beside the document, never overwriting a file. */
async function writeImage(documentPath: string, roots: string[], bytes: Buffer, stem: string, extension: string, folderName: string): Promise<string> {
  if (!safeFolder(folderName)) throw new Error(t('画像の保存先は文書からの相対フォルダーで指定してください。'));
  const { parent, inside } = await workspaceCheck(documentPath, roots);
  if (!inside(parent)) throw new Error(t('ワークスペース内のMarkdownで画像を貼り付けてください。'));
  const folder = join(parent, ...folderName.split(/[\\/]+/).filter(Boolean));
  await mkdir(folder, { recursive: true });
  const actual = await realpath(folder);
  if (!inside(actual) || actual !== folder) throw new Error(t('画像の保存先にシンボリックリンクは使えません。'));
  for (let attempt = 1; ; attempt++) {
    const name = `${stem}${attempt > 1 ? '-' + attempt : ''}.${extension}`;
    try {
      await writeFile(join(actual, name), bytes, { flag: 'wx', mode: 0o600 });
      return './' + folderName.split(/[\\/]+/).filter(Boolean).map(encodeURIComponent).join('/') + '/' + markdownHref(name).slice(2);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || attempt >= 50) throw error;
    }
  }
}
const linkable = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
/**
 * An image the user chose with the file picker. Inside the workspace it is linked where it is;
 * from elsewhere it is copied beside the document like a pasted image, under its own name.
 */
export async function importImageFile(documentPath: string, roots: string[], filePath: string, folderName = '.markdown-lens-images'): Promise<string> {
  const target = await realpath(filePath);
  const { parent, inside } = await workspaceCheck(documentPath, roots);
  const path = relative(parent, target);
  // Another drive has no relative path (Windows), so such an image is copied like one from outside.
  if (inside(target) && inside(parent) && linkable.test(target) && !isAbsolute(path)) return markdownHref(path.split(sep).join('/'));
  if (/\.(avif|svg)$/i.test(target)) throw new Error(t('SVG・AVIFの画像は、ワークスペース内にあるものだけ挿入できます。PNG・JPEG・GIF・WebPを使うか、画像をワークスペースに置いてください。'));
  if ((await stat(target)).size > MAX_IMAGE_BYTES) throw new Error(t('画像は10MB以下で選んでください。'));
  const { bytes, extension } = imageBytes(await readFile(target));
  const stem = basename(target, extname(target)).normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || randomUUID();
  return writeImage(documentPath, roots, bytes, stem, extension, folderName);
}
