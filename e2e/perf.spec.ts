/*
 * Layer 5.6 interaction speed: from a key press to the preview drawn, from a press on a row to its card drawn; at full
 * speed and with the phone's processor slowed 4 and 6 times. Medians of 5 are recorded for the old/new comparison.
 */
import { test, type Page } from '@playwright/test';
import { act, expect, fresh, record, rest } from './support/site';

/** Time (ms) from an input event to the first change of the page that follows it */
async function timeTo(page: Page, run: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { t0: number; t1: number };
    w.t0 = 0;
    w.t1 = 0;
    const mark = () => { if (!w.t0) w.t0 = performance.now(); };
    addEventListener('keydown', mark, { capture: true, once: true });
    addEventListener('pointerdown', mark, { capture: true, once: true });
    new MutationObserver((_, o) => { if (w.t0 && !w.t1) { w.t1 = performance.now(); o.disconnect(); } }).observe(document.querySelector('main')!, { childList: true, subtree: true, attributes: true, characterData: true });
  });
  await run();
  await page.waitForFunction(() => (window as unknown as { t1: number }).t1 > 0);
  return page.evaluate(() => { const w = window as unknown as { t0: number; t1: number }; return w.t1 - w.t0; });
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;

for (const slow of [1, 4, 6])
  test(`typing and opening, processor ${slow === 1 ? 'at full speed' : `${slow}× slower`}`, async ({ page, isMobile, context }, info) => {
    test.skip(slow > 1 && !isMobile, 'slowed processors: phones');
    const cdp = await context.newCDPSession(page);
    await fresh(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
    const typing: number[] = [], opening: number[] = [];
    for (let i = 0; i < 5; i++) {
      await act(page, isMobile, 'esc');
      await act(page, isMobile, 'clickBox');
      typing.push(await timeTo(page, () => page.keyboard.press('v')));
      await rest(page);
      opening.push(await timeTo(page, () => page.locator('main section.panel:not(.leave *) .row').nth(1).click()));
      await rest(page);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const result = { typing: Math.round(median(typing)), opening: Math.round(median(opening)) };
    record({ project: info.project.name, test: 'speed', step: `cpu ${slow}x`, ...result });
    info.annotations.push({ type: 'ms', description: JSON.stringify(result) });
    if (slow === 1) expect(result.typing, 'key to preview').toBeLessThanOrEqual(100);
  });
