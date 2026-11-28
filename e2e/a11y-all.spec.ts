/*
 * Layer 5.4 accessibility on every screen (WCAG 2.2 AA rules, axe), the keyboard alone through a whole search,
 * the page at 200 % zoom, and reduced motion. Each screen's violations are recorded for the old/new comparison.
 */
import AxeBuilder from '@axe-core/playwright';
import { test } from '@playwright/test';
import { DESKTOP_ONLY, RECIPES, act, expect, fresh, record } from './support/site';

for (const [state, recipe] of Object.entries(RECIPES))
  test(`axe: ${state}`, async ({ page, isMobile }, info) => {
    test.skip(isMobile && DESKTOP_ONLY.has(state), 'desktop panel folding');
    await fresh(page);
    for (const s of recipe) await act(page, isMobile, s);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    // the light grey small text the user chose to keep (exam years, the No Results hint) is an accepted exception
    const ACCEPTED = ['color-contrast: .exam', 'color-contrast: .none-hint'];
    const found = r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`).sort();
    record({ project: info.project.name, test: 'axe', step: state, found });
    expect(found.filter((f) => !ACCEPTED.includes(f))).toEqual([]);
  });

test('keyboard only: search, open a result, \uff1c, close; the focus always shows', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  await fresh(page);
  const ring = () => page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body) return 'nothing';
    const s = getComputedStyle(a);
    return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 ? 'ring' : a.matches('input') ? 'ring' : `no ring on ${a.tagName}.${a.className}`;
  });
  await page.keyboard.press('/');
  await act(page, false, 'none');
  await expect(page.locator('input[type=search]')).toBeFocused();
  await page.keyboard.type('villa');
  await page.keyboard.press('Enter');
  await act(page, false, 'none');
  const seen: string[] = [];
  let opened = false;
  for (let i = 0; i < 12 && !opened; i++) {
    await page.keyboard.press('Tab');
    seen.push(await ring());
    if (await page.evaluate(() => !!document.activeElement?.matches('.row'))) {
      await page.keyboard.press('Enter');
      await act(page, false, 'none');
      opened = true;
    }
  }
  expect(opened, 'a result row reached with Tab').toBe(true);
  await expect(page.locator('main section.panel.card')).toBeVisible();
  // the card took the focus (A4): the next Tab reaches its \uff1c
  await page.keyboard.press('Tab');
  seen.push(await ring());
  await expect(page.locator('main section.panel.card [aria-label="Back"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await act(page, false, 'none');
  await expect(page.locator('main section.panel .row').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await act(page, false, 'none');
  await expect(page.locator('main section.panel:not(.leave *)')).toHaveCount(0);
  expect(seen.filter((s) => s !== 'ring')).toEqual([]);
});

test('200 % zoom (a 640 × 400 page): the phone layout, nothing overlapping', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop browser zoomed');
  await page.setViewportSize({ width: 640, height: 400 });
  await fresh(page);
  await act(page, false, 'clickBox');
  await act(page, false, 'search:villa');
  await expect(page.locator('.topbar')).toBeVisible();
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
  const over = await page.evaluate(() => {
    const a = document.querySelector('.topbar')!.getBoundingClientRect();
    const b = document.querySelector('main section.panel:not(.leave *)')!.getBoundingClientRect();
    return Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5;
  });
  expect(over).toBe(false);
});

test('reduced motion: panels come and go at once, the map jumps', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fresh(page);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  const anim = await page.locator('main section.panel:not(.leave *)').evaluate((e) => {
    const s = getComputedStyle(e);
    return [s.animationName, s.animationDuration, s.transitionDuration];
  });
  expect(anim.every((x) => /none|^0s|^0s,/.test(x) || x.split(',').every((p) => /^\s*0s\s*$|none/.test(p)))).toBe(true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(50);
  await expect(page.locator('.leave')).toBeHidden();
});
