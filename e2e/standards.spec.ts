/*
 * Professional standards on every screen (user, 2026-11-30): WCAG 2.2, Apple HIG, Google Material.
 * - Reach: on touch screens every control answers a finger over 44 x 44 px (WCAG 2.5.5, Apple HIG 44 pt); with a
 *   mouse at least 24 x 24 px (WCAG 2.5.8). Map marks are excepted: their place is the information (WCAG 2.5.8 Essential).
 * - Contrast: text 4.5:1, large text (24 px, or 18.66 px bold) 3:1 (WCAG 1.4.3); inactive controls are excepted.
 * - Text size: at least 11 px (Apple HIG minimum 11 pt); the map source line keeps its size (user, 2026-11-30).
 * - Focus ring: at least 2 px and 3:1 against what is behind it (WCAG 2.4.7, 2.4.13).
 * - Phone search box text at least 16 px (iPhone zooms the page in otherwise).
 * - Text spacing raised as WCAG 1.4.12 allows: no text is cut off.
 * - Phone sheet: every height can be reached by pressing the grab bar, without dragging (WCAG 2.5.7); the title area does not resize on a press.
 */
import { expect, test, type Page } from '@playwright/test';
import { act, fresh, RECIPES, DESKTOP_ONLY } from './support/site';

/** Things a press acts on, outside the map marks */
const CONTROLS = 'button:not(:disabled), a[href], input, [role="button"], .p-head.drag';
/** Text that keeps a size or a cut on purpose: the map source line (user), text for screen readers only */
const TEXT_EXCEPT = '.credit, .sr-only';

async function measure(page: Page, touch: boolean) {
  return page.evaluate(
    ({ CONTROLS, TEXT_EXCEPT, touch }) => {
      const lum = (c: number[]) => {
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
      };
      const rgba = (s: string) => (s.match(/[\d.]+/g) || []).map(Number);
      const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
      const blend = (top: number[], under: number[]) => { const a = top[3] ?? 1; return [0, 1, 2].map((i) => top[i]! * a + under[i]! * (1 - a)); };
      const bgOf = (el: Element | null): number[] | null => {
        const chain: number[][] = [];
        for (let e = el; e; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.backgroundImage !== 'none' || e.classList.contains('map-canvas')) return null;
          const c = rgba(cs.backgroundColor);
          if ((c[3] ?? 1) > 0) chain.push(c);
          if ((c[3] ?? 1) >= 1) break;
        }
        let col = [255, 255, 255];
        for (const c of chain.reverse()) col = blend(c, col);
        return col;
      };
      const shown = (e: Element) => {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
      };
      const name = (e: Element) => (e.getAttribute('aria-label') || e.textContent || e.className.toString()).trim().replace(/\s+/g, ' ').slice(0, 30);
      const out: string[] = [];
      // reach: the points a finger (44) or a mouse (24) may press, around the middle, land on the control itself
      const need = touch ? 44 : 24;
      for (const c of [...document.querySelectorAll(CONTROLS)].filter(shown)) {
        if (c.closest('svg.overlay')) continue;
        // the search text is reached through its whole box
        const e = c.tagName === 'INPUT' ? c.closest('.sbox') ?? c : c;
        const r = c.getBoundingClientRect();
        const cx = r.x + r.width / 2, cy = r.y + r.height / 2, h = need / 2 - 1; // 1 px allowed for sub-pixel placement
        // the screen's own edge ends the reach there: points past it are not pressed
        const pts = [[cx - h, cy], [cx + h, cy], [cx, cy - h], [cx, cy + h]].map(([x, y]) => [Math.min(Math.max(x!, 0), innerWidth - 1), Math.min(Math.max(y!, 0), innerHeight - 1)]);
        const miss = pts.filter(([x, y]) => { const at = document.elementFromPoint(x!, y!); return !at || !(at === e || e.contains(at)); });
        if (miss.length) out.push(`reach ${need}: ${c.tagName.toLowerCase()}.${c.className.toString().split(' ')[0]} "${name(c)}" (${Math.round(r.width)}×${Math.round(r.height)}) misses ${miss.map(([x, y]) => { const at = document.elementFromPoint(x!, y!); return at ? at.className.toString().split(' ')[0] || at.tagName : 'none'; }).join(',')}`);
      }
      // contrast and size of every text with its own words
      const seen = new Set<Element>();
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement;
        if (!el || seen.has(el) || !(n.textContent || '').trim() || !shown(el) || el.closest('svg')) continue;
        seen.add(el);
        if (el.closest(TEXT_EXCEPT)) continue;
        const cs = getComputedStyle(el);
        const px = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
        if (px < 11) out.push(`text under 11 px: "${n.textContent!.trim().slice(0, 20)}" ${px}px`);
        if (el.closest(':disabled, .off, [aria-disabled="true"]')) continue;
        const bg = bgOf(el);
        if (!bg) continue;
        const fg = rgba(cs.color);
        const r = ratio((fg[3] ?? 1) < 1 ? blend(fg, bg) : fg, bg);
        const min = px >= 24 || (bold && px >= 18.66) ? 3 : 4.5;
        if (r < min) out.push(`contrast ${r.toFixed(2)} < ${min}: "${n.textContent!.trim().slice(0, 20)}"`);
      }
      return out;
    },
    { CONTROLS, TEXT_EXCEPT, touch },
  );
}

for (const [name, steps] of Object.entries(RECIPES))
  test(`reach, contrast, text size: ${name}`, async ({ page, isMobile }) => {
    test.skip(isMobile && DESKTOP_ONLY.has(name), 'desktop only');
    await fresh(page);
    for (const s of steps) await act(page, isMobile, s);
    await page.mouse.move(0, 0).catch(() => {});
    expect(await measure(page, isMobile)).toEqual([]);
  });

test('focus ring: 2 px or more, 3:1 against what is behind it', async ({ page, isMobile }) => {
  await fresh(page);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  await page.locator('.row').first().focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => {
    const cs = getComputedStyle(document.activeElement!);
    return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), colour: cs.outlineColor };
  });
  expect(ring.style).not.toBe('none');
  expect(ring.width).toBeGreaterThanOrEqual(2);
  const ink = ring.colour.match(/\d+/g)!.map(Number);
  const lum = (c: number[]) => c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  // the panel is white; the list rows turn soft blue (#f0f6fc) under the pointer
  for (const bg of [[255, 255, 255], [240, 246, 252]]) expect((Math.max(lum(ink), lum(bg)) + 0.05) / (Math.min(lum(ink), lum(bg)) + 0.05)).toBeGreaterThanOrEqual(3);
});

test('phone search box: text 16 px or more (iPhone does not zoom in)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone');
  await fresh(page);
  expect(await page.locator('input[aria-label="Search"]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
});

test('text spacing raised as WCAG 1.4.12 allows: nothing is cut off', async ({ page, isMobile }) => {
  for (const steps of [RECIPES['results-small']!, RECIPES['card-list']!, RECIPES['category-plain']!, RECIPES['typing-recent']!]) {
    await fresh(page);
    for (const s of steps) await act(page, isMobile, s);
    await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }' });
    await page.waitForTimeout(300);
    const cut = await page.evaluate((except) =>
      [...document.querySelectorAll('body *')]
        .filter((e) => {
          if (e.closest(except) || e.closest('svg') || e.children.length || !(e.textContent || '').trim()) return false;
          const cs = getComputedStyle(e);
          return (cs.overflow.includes('hidden') || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1);
        })
        .map((e) => (e.textContent || '').trim().slice(0, 30)),
    TEXT_EXCEPT);
    expect(cut, steps.join(' > ')).toEqual([]);
  }
});

test('phone sheet: a press on the grab bar reaches every height, without dragging (WCAG 2.5.7)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone');
  await fresh(page);
  for (const s of RECIPES['results-countries']!) await act(page, isMobile, s);
  const sheet = page.locator('section.panel.m.sheet');
  const state = () => sheet.evaluate((e) => (e.classList.contains('full') ? 'full' : e.classList.contains('fold') ? 'fold' : 'half'));
  const head = page.locator('section.panel.m.sheet .p-head.drag');
  const grab = page.locator('section.panel.m.sheet .grab-btn');
  /** A finger on the grab bar */
  const tap = async () => {
    const b = (await grab.boundingBox())!;
    expect(b.width >= 44 && b.height >= 44, 'grab bar reached over 44 × 44 px').toBe(true);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + 6);
    await page.waitForTimeout(500);
  };
  // half, full, folded, half again (T11-2, user 2026-11-30)
  expect(await state()).toBe('half');
  await tap();
  expect(await state()).toBe('full');
  await tap();
  expect(await state()).toBe('fold');
  await tap();
  expect(await state()).toBe('half');
  // a press on the title area away from the grab bar and the buttons changes nothing (user, 2026-12-02)
  const h = (await head.boundingBox())!;
  await page.touchscreen.tap(h.x + h.width * 0.3, h.y + h.height - 10);
  await page.waitForTimeout(500);
  expect(await state()).toBe('half');
});
