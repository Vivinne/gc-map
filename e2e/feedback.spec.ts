/*
 * Layer 5.3 feedback (R9, appendix C) on the built site: every control a screen shows gives a pointer cursor and a
 * visible change while pressed, and moves down 1 px; a grey (disabled) control gives none. Map marks answer by the
 * map moving, not by a press look. Also: a long press on a marker opens nothing; a double click opens once.
 * The look of every control while pressed is recorded for the old/new comparison.
 */
import { test, type Page } from '@playwright/test';
import { DESKTOP_ONLY, PARK, RECIPES, act, expect, fresh, record, stateOf } from './support/site';

const CONTROLS = 'nav.rail button, .topbar button, form.sbox button, main section.panel:not(.leave *) button, main section.panel:not(.leave *) a, main section.panel:not(.leave *) summary, .ctrls button, .map-tiles button';

/** Presses one control (released away from it, so it does not act) and reads its look before and during the press */
async function press(page: Page, i: number) {
  const el = page.locator(CONTROLS).nth(i);
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  const look = () =>
    el.evaluate((e) => {
      const s = getComputedStyle(e);
      return { cursor: s.cursor, bg: s.backgroundColor, color: s.color, shadow: s.boxShadow, transform: s.transform, disabled: (e as HTMLButtonElement).disabled || e.getAttribute('aria-disabled') === 'true' };
    });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(150);
  const hover = await look();
  await page.mouse.down();
  await page.waitForTimeout(150);
  const down = await look();
  await page.mouse.move(PARK.x, PARK.y);
  await page.mouse.up();
  await page.waitForTimeout(150);
  const name = await el.evaluate((e) => `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').split(' ')[0]} ${e.getAttribute('aria-label') ?? (e.textContent ?? '').trim().slice(0, 24)}`);
  return { name, hover, down };
}

for (const [state, recipe] of Object.entries(RECIPES))
  test(`press look: ${state}`, async ({ page, isMobile }, info) => {
    test.skip(isMobile && DESKTOP_ONLY.has(state), 'desktop panel folding');
    test.setTimeout(5 * 60 * 1000);
    await fresh(page);
    for (const s of recipe) await act(page, isMobile, s);
    const n = await page.locator(CONTROLS).count();
    const bad: string[] = [];
    // each kind of control once (the list rows of one list look alike)
    const seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      const el = page.locator(CONTROLS).nth(i);
      if (!(await el.isVisible())) continue;
      const kind = await el.evaluate((e) => `${e.tagName}.${e.getAttribute('class') ?? ''}`);
      if (seen.has(kind)) continue;
      seen.add(kind);
      const { name, hover, down } = await press(page, i);
      record({ project: info.project.name, test: `press ${state}`, step: name, hover, down });
      if (hover.disabled) {
        if (hover.cursor === 'pointer') bad.push(`${name}: grey, but a pointer cursor`);
        if (JSON.stringify(hover) !== JSON.stringify(down)) bad.push(`${name}: grey, but changes when pressed`);
        continue;
      }
      if (!isMobile && hover.cursor !== 'pointer') bad.push(`${name}: cursor ${hover.cursor}`);
      if (down.bg === hover.bg && down.color === hover.color && down.shadow === hover.shadow && down.transform === hover.transform) bad.push(`${name}: looks the same while pressed`);
      if (down.transform !== 'matrix(1, 0, 0, 1, 0, 1)') bad.push(`${name}: does not move down 1 px while pressed (${down.transform})`);
      // after the press the page is as before: the press was released away from the control
      await page.waitForTimeout(50);
    }
    expect(bad).toEqual([]);
  });

test('a long press on a marker opens nothing; a double click on a marker or a row opens once', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse');
  await fresh(page);
  await act(page, false, 'zoomTo');
  const dot = page.locator('svg.overlay circle.mk.dot').first();
  const b = (await dot.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
  await page.waitForTimeout(600);
  expect((await stateOf(page)).panel, 'long press').toBe('');
  const m0 = new URL(page.url()).searchParams.get('m')!;
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  await act(page, false, 'none');
  const s = await stateOf(page);
  expect(s.panel).toContain('card');
  expect(s.history, 'one step for a double click').toBe(2);
  record({ project: 'desktop', test: 'double click', step: 'marker', zoomBefore: m0.split(',')[2], zoomAfter: new URL(page.url()).searchParams.get('m')!.split(',')[2] });
  await act(page, false, 'esc');
  await act(page, false, 'clickBox');
  await act(page, false, 'search:villa');
  await page.locator('main section.panel:not(.leave *) .row').first().dblclick();
  await act(page, false, 'none');
  const t = await stateOf(page);
  expect(t.panel).toContain('card');
  expect(t.history).toBe(3);
});
