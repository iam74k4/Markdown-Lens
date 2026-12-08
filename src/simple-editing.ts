import type { RichEditor } from './rich-editor';
import { t } from './i18n';

/**
 * Easy edit: a labeled toolbar under the header for people who do not write
 * Markdown. Its buttons carry `data-format`, so the editor runs them exactly
 * like the selection toolbar; this module adds the switch, the block menu,
 * the table size grid and the empty-line hint.
 */
export function simpleEditing(options: { editor: () => RichEditor | undefined; post: (message: unknown) => void }) {
  const $ = (id: string) => document.getElementById(id)!;
  const toggle = $('simple-editing') as HTMLButtonElement, toolbar = $('simple-toolbar');
  const blockButton = $('simple-block') as HTMLButtonElement, blockMenu = $('simple-block-menu'), blockLabel = $('simple-block-label');
  const tableButton = $('simple-table') as HTMLButtonElement, picker = $('table-picker'), size = $('table-picker-size');
  const header = document.querySelector<HTMLElement>('.toolbar')!;
  const items = () => [...blockMenu.querySelectorAll<HTMLButtonElement>('[data-block]')];
  const cells = () => [...picker.querySelectorAll<HTMLButtonElement>('[data-rows]')];
  let enabled = false, hostValue: boolean | undefined, source = false;
  const caretHint = t('文字を入力 ／ 上のボタンで見出し・リスト・表などを追加'), emptyHint = t('ここに入力して書き始めます');

  function hint() { options.editor()?.setPlaceholder(enabled ? caretHint : undefined, emptyHint); }
  function apply(value: boolean) {
    enabled = value;
    toggle.setAttribute('aria-pressed', String(value));
    document.body.classList.toggle('simple-editing', value);
    update(source); hint();
  }
  toggle.addEventListener('click', () => {
    apply(!enabled);
    options.post({ type: 'setSimpleEditing', value: enabled });
  });
  // Every button in the bar keeps the text selection in the editor.
  toolbar.addEventListener('mousedown', event => { if ((event.target as Element).closest('button')) event.preventDefault(); });

  /* One Tab stop for the whole bar; arrow keys move between its buttons. */
  const tops = () => [...toolbar.querySelectorAll<HTMLButtonElement>('.simple-block > button, .simple-group > button')];
  const rove = (current: HTMLButtonElement) => { for (const b of tops()) b.tabIndex = b === current ? 0 : -1; };
  rove(blockButton);
  toolbar.addEventListener('focusin', event => { const target = event.target as HTMLButtonElement; if (tops().includes(target)) rove(target); });
  toolbar.addEventListener('keydown', event => {
    const target = event.target as HTMLButtonElement;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const buttons = tops().filter(b => !b.disabled), index = buttons.indexOf(target); if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  });

  /* Block menu: 大見出し / 中見出し / 小見出し / 本文 / コードブロック. */
  function openBlocks(focusLast = false) {
    closeTable();
    blockMenu.hidden = false; blockButton.setAttribute('aria-expanded', 'true');
    const list = items(), checked = list.find(item => item.getAttribute('aria-checked') === 'true');
    (focusLast ? list[list.length - 1] : checked ?? list[0]).focus();
  }
  function closeBlocks(restore = false) {
    if (blockMenu.hidden) return;
    blockMenu.hidden = true; blockButton.setAttribute('aria-expanded', 'false');
    if (restore) blockButton.focus();
  }
  blockButton.addEventListener('click', () => blockMenu.hidden ? openBlocks() : closeBlocks());
  blockButton.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); openBlocks(event.key === 'ArrowUp'); }
  });
  blockMenu.addEventListener('keydown', event => {
    const list = items(), index = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => { event.preventDefault(); list[(i + list.length) % list.length].focus(); };
    if (event.key === 'ArrowDown') go(index + 1);
    else if (event.key === 'ArrowUp') go(index - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(list.length - 1);
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeBlocks(true); }
    else if (event.key === 'Tab') closeBlocks();
  });
  blockMenu.addEventListener('click', event => {
    const item = (event.target as Element).closest<HTMLButtonElement>('[data-block]'); if (!item) return;
    closeBlocks();
    options.editor()?.command(item.dataset.block!);
  });

  /* Table size grid: choose columns × rows by pointing or with the arrow keys. */
  let rows = 3, columns = 3;
  function mark(r: number, c: number, focus = false) {
    rows = r; columns = c;
    for (const cell of cells()) {
      const inside = Number(cell.dataset.rows) <= r && Number(cell.dataset.columns) <= c;
      cell.classList.toggle('selected', inside);
      const current = Number(cell.dataset.rows) === r && Number(cell.dataset.columns) === c;
      cell.tabIndex = current ? 0 : -1;
      if (current && focus) cell.focus();
    }
    size.textContent = t('{0}列 × {1}行', c, r);
  }
  function openTable() {
    closeBlocks();
    picker.hidden = false; tableButton.setAttribute('aria-expanded', 'true');
    const left = tableButton.offsetLeft, room = toolbar.clientWidth - picker.offsetWidth - 8;
    picker.style.left = `${Math.max(0, Math.min(left, room))}px`;
    picker.style.top = `${tableButton.offsetTop + tableButton.offsetHeight + 4}px`;
    mark(3, 3, true);
  }
  function closeTable(restore = false) {
    if (picker.hidden) return;
    picker.hidden = true; tableButton.setAttribute('aria-expanded', 'false');
    if (restore) tableButton.focus();
  }
  tableButton.addEventListener('click', () => picker.hidden ? openTable() : closeTable());
  picker.addEventListener('pointerover', event => {
    const cell = (event.target as Element).closest<HTMLButtonElement>('[data-rows]');
    if (cell) mark(Number(cell.dataset.rows), Number(cell.dataset.columns));
  });
  picker.addEventListener('keydown', event => {
    const move: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] };
    if (move[event.key]) {
      event.preventDefault();
      mark(Math.min(6, Math.max(1, rows + move[event.key][0])), Math.min(8, Math.max(1, columns + move[event.key][1])), true);
    } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeTable(true); }
    else if (event.key === 'Tab') { event.preventDefault(); closeTable(true); }
  });
  picker.addEventListener('click', event => {
    const cell = (event.target as Element).closest<HTMLButtonElement>('[data-rows]'); if (!cell) return;
    const r = Number(cell.dataset.rows), c = Number(cell.dataset.columns);
    closeTable();
    options.editor()?.insertTable(r, c);
  });
  document.addEventListener('pointerdown', event => {
    const target = event.target as Node;
    if (!blockMenu.hidden && !blockMenu.contains(target) && !blockButton.contains(target)) closeBlocks();
    if (!picker.hidden && !picker.contains(target) && !tableButton.contains(target)) closeTable();
  });

  /* The block label follows the cursor. */
  document.addEventListener('editor-selection-change', () => {
    const block = options.editor()?.blockType ?? 'paragraph';
    const level = /^h([4-6])$/.exec(block)?.[1];
    const match = items().find(item => item.dataset.block === block);
    for (const item of items()) item.setAttribute('aria-checked', String(item === match));
    blockLabel.textContent = match?.textContent?.trim() || (level ? t('見出し {0}', Number(level)) : t('本文'));
  });

  /* Panels below the header follow its height, which grows when the bar wraps. */
  new ResizeObserver(() => document.documentElement.style.setProperty('--header-height', `${Math.round(header.getBoundingClientRect().height)}px`)).observe(header);

  function update(sourceOpen: boolean) {
    source = sourceOpen;
    toolbar.hidden = !enabled || sourceOpen || !options.editor();
    if (toolbar.hidden) { closeBlocks(); closeTable(); }
  }
  return {
    update,
    /** Follow the setting only when it changes, so a click is never undone by an older update. */
    sync(value: boolean) { if (value !== hostValue) { hostValue = value; if (value !== enabled) apply(value); } },
    /** Re-apply the hint after the editor is created. */
    attach: hint,
    get enabled() { return enabled; },
  };
}
