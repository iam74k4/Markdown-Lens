/**
 * Compact hover cards for icon buttons: the name, plus the keyboard shortcut
 * when there is one. Buttons opt in with `data-tip` (and `data-keys`, written
 * as "Mod+Shift+Z"). The visible text duplicates the accessible name, so the
 * card itself stays out of the accessibility tree.
 */
export function tooltips(root: Document = document) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const card = root.createElement('div');
  card.className = 'ui-tooltip'; card.setAttribute('aria-hidden', 'true'); card.hidden = true;
  root.body.append(card);
  let current: HTMLElement | undefined, timer = 0, warm = 0;

  const keys = (value: string) => value.split('+').map(key => {
    if (key === 'Mod') return mac ? '⌘' : 'Ctrl';
    if (key === 'Shift') return mac ? '⇧' : 'Shift';
    if (key === 'Alt') return mac ? '⌥' : 'Alt';
    if (key === 'Escape') return 'Esc';
    return key;
  });
  function target(node: EventTarget | null) {
    const element = (node as Element | null)?.closest?.<HTMLElement>('[data-tip]');
    // Buttons in the ⋯ panel already show their name as text.
    return element && !element.closest('#tools-panel') ? element : undefined;
  }
  function place(element: HTMLElement) {
    const rect = element.getBoundingClientRect(), width = card.offsetWidth, height = card.offsetHeight;
    const left = Math.max(6, Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - 6));
    const below = rect.bottom + 6, above = rect.top - height - 6;
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(below + height <= innerHeight - 6 || above < 6 ? below : above)}px`;
  }
  function show(element: HTMLElement) {
    clearTimeout(timer);
    if (!element.isConnected || element.closest('[hidden]')) return;
    current = element;
    const label = root.createElement('span'); label.textContent = element.dataset.tip ?? '';
    card.replaceChildren(label);
    if (element.dataset.keys) {
      const group = root.createElement('span'); group.className = 'ui-tooltip-keys';
      for (const key of keys(element.dataset.keys)) { const kbd = root.createElement('kbd'); kbd.textContent = key; group.append(kbd); }
      card.append(group);
    }
    card.hidden = false; place(element);
  }
  function hide() {
    clearTimeout(timer);
    if (!card.hidden) warm = Date.now();
    card.hidden = true; current = undefined;
  }
  function schedule(element: HTMLElement) {
    if (element === current) return;
    clearTimeout(timer);
    // Moving along a toolbar shows the next card at once.
    timer = window.setTimeout(() => show(element), Date.now() - warm < 600 || !card.hidden ? 0 : 450);
  }
  root.addEventListener('pointerover', event => {
    const element = target(event.target);
    if (element) schedule(element);
    else if (current || timer) hide();
  });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('focusin', event => {
    const element = target(event.target);
    if (element && element.matches(':focus-visible')) show(element); else hide();
  });
  root.addEventListener('focusout', hide);
  root.addEventListener('pointerdown', hide, true);
  root.addEventListener('keydown', event => { if (event.key === 'Escape' && current) hide(); }, true);
  addEventListener('scroll', hide, { passive: true, capture: true });
  addEventListener('blur', hide);
  return { hide };
}
