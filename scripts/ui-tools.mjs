import { expect } from '@playwright/test';

// Exercise the same disclosure paths as users; do not force-click hidden controls.
export async function revealTool(frame, selector) {
  if (selector.startsWith('[data-format')) {
    // Common commands are on the editing toolbar above Preview while it is shown; the rest are in ⋯ or the selection toolbar.
    const bar = frame.locator(`#simple-toolbar ${selector}`);
    if (await bar.isVisible()) return bar;
  }
  const control = frame.locator(selector.startsWith('[data-format') ? `:is(#formatting, #insert-tools) ${selector}` : selector);
  if (await control.isVisible()) return control;
  await frame.locator('#more-tools').click();
  if (await control.evaluate(el => !!el.closest('#formatting'))) await frame.locator('#show-formatting').click();
  await expect(control).toBeVisible();
  return control;
}
export async function clickTool(frame, selector) {
  await (await revealTool(frame, selector)).click();
}
