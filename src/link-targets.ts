import { headingSlug } from './markdown-syntax';

/**
 * Link destinations built from choices in the insert dialogs. Pure, so the
 * webview, the extension host and unit tests share exactly the same rules.
 */

/** Characters that would end or change a Markdown link destination; everything else stays readable. */
const unsafe = /[\s%<>()[\]#?\\^`{}|"]/gu;
const encode = (c: string) => c.charCodeAt(0) < 128 ? '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0') : encodeURIComponent(c);

/** A relative POSIX path (`docs/a b.md`, `../x.md`) as a link destination: `./docs/a%20b.md`. */
export function markdownHref(relativePath: string): string {
  const parts = relativePath.split('/').filter(part => part !== '' && part !== '.');
  const path = parts.map(part => part === '..' ? part : part.replace(unsafe, encode)).join('/');
  return parts[0] === '..' ? path : './' + path;
}

/** GitHub-style anchors for headings in document order: repeated titles get -1, -2. */
export function anchorSlugs(titles: string[]): string[] {
  const counts = new Map<string, number>();
  return titles.map(title => {
    const base = headingSlug(title), count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    return count ? `${base}-${count}` : base;
  });
}

const allowed = /^(https?:\/\/|mailto:|#|\/|\.\.?\/)/i;
/** What someone types as a web address: `www.example.com` gains https://. Returns undefined when it cannot be a link. */
export function normalizeLinkInput(value: string): string | undefined {
  let href = value.trim();
  if (!href || /[\r\n\0]/.test(href)) return;
  if (/^www\.[^\s/]+\.[^\s/]/i.test(href)) href = 'https://' + href;
  else if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(href)) href = 'mailto:' + href;
  // Spaces would end the destination: an in-page anchor becomes the heading's slug, anything else is percent-encoded.
  if (/\s/.test(href)) href = href.startsWith('#') ? '#' + headingSlug(href.slice(1)) : href.replace(/\s/g, encode);
  return allowed.test(href) ? href : undefined;
}

/** Narrow a file list by every word typed, ignoring case; nearest files first. */
export function filterTargets<T extends { label: string }>(items: T[], query: string, limit = 200): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(item => words.every(word => item.label.toLowerCase().includes(word))).slice(0, limit);
}
