/*
 * Layer 5.5 compatibility (appendix F): devices × in-app browser frames × turned × keyboard × dark mode, picked
 * pairwise (every pair of options meets at least once). Each combination runs a whole search and the layout checks.
 * Chrome's engine only (Safari's and Firefox's cannot be installed here); system font size is not emulated.
 */
import { test } from '@playwright/test';
import { act, expect, fresh, problems, rest } from './support/site';

const DEVICES: Record<string, [number, number]> = {
  'iPhone SE': [375, 667], 'iPhone mini': [375, 812], 'iPhone 12–14': [390, 844], 'iPhone 14 Pro–16': [393, 852], 'iPhone Plus / Pro Max': [430, 932],
  'iPad mini': [744, 1133], iPad: [820, 1180], 'Galaxy A': [360, 740], Pixel: [412, 915], 'Galaxy S': [360, 780], 'Fold inside': [673, 841], 'Fold outside': [344, 882],
};
/** Height an in-app browser's own bars take */
const FRAMES: Record<string, number> = { plain: 0, LINE: 100, Instagram: 120, Facebook: 110 };
const OPTIONS = { device: Object.keys(DEVICES), frame: Object.keys(FRAMES), turn: ['upright', 'turned'], keyboard: ['down', 'up'], dark: ['light', 'dark'] };
type Combo = Record<keyof typeof OPTIONS, string>;

/** Greedy pairwise: each new combination covers as many not yet met pairs as it can */
function pairwise(): Combo[] {
  const keys = Object.keys(OPTIONS) as (keyof typeof OPTIONS)[];
  const need = new Set<string>();
  for (let i = 0; i < keys.length; i++) for (let k = i + 1; k < keys.length; k++) for (const a of OPTIONS[keys[i]!]) for (const b of OPTIONS[keys[k]!]) need.add(`${keys[i]}=${a}|${keys[k]}=${b}`);
  const pairs = (c: Combo) => { const out: string[] = []; for (let i = 0; i < keys.length; i++) for (let k = i + 1; k < keys.length; k++) out.push(`${keys[i]}=${c[keys[i]!]}|${keys[k]}=${c[keys[k]!]}`); return out; };
  const all: Combo[] = [];
  const build = (i: number, c: Partial<Combo>) => (i === keys.length ? all.push(c as Combo) : OPTIONS[keys[i]!].forEach((v) => build(i + 1, { ...c, [keys[i]!]: v })));
  build(0, {});
  const chosen: Combo[] = [];
  while (need.size) {
    let best = all[0]!, gain = -1;
    for (const c of all) { const g = pairs(c).filter((p) => need.has(p)).length; if (g > gain) (best = c), (gain = g); }
    chosen.push(best);
    for (const p of pairs(best)) need.delete(p);
  }
  return chosen;
}

for (const c of pairwise())
  test(`${c.device}, ${c.frame}, ${c.turn}, keyboard ${c.keyboard}, ${c.dark}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone and tablet combinations');
    let [w, h] = DEVICES[c.device]!;
    if (c.turn === 'turned') [w, h] = [h, w];
    h -= FRAMES[c.frame]!;
    await page.setViewportSize({ width: w, height: h });
    if (c.dark === 'dark') await page.emulateMedia({ colorScheme: 'dark' });
    await fresh(page);
    // a tablet or large phone turned is wider than 900 px: the site shows its desktop layout there
    const phone = w <= 900;
    const bad: string[] = [];
    const check = async (label: string) => { for (const p of await problems(page, phone)) bad.push(`${label}: ${p}`); };
    await act(page, phone, 'clickBox');
    if (c.keyboard === 'up') await page.setViewportSize({ width: w, height: Math.round(h * 0.55) });
    await page.keyboard.type('villa');
    await rest(page);
    await check('typing');
    const box = await page.locator('form.sbox').first().boundingBox();
    if (box && box.y + box.height > page.viewportSize()!.height) bad.push('search box under the keyboard');
    await page.keyboard.press('Enter');
    if (c.keyboard === 'up') await page.setViewportSize({ width: w, height: h });
    await rest(page);
    await check('results');
    await act(page, phone, 'row');
    await check('card');
    await expect(page.locator('main section.panel.card')).toBeVisible();
    // dark mode on the phone: the site keeps its own light colours (color-scheme: only light)
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('main section.panel.card')!).backgroundColor)).toBe('rgb(255, 255, 255)');
    await act(page, phone, 'back');
    await act(page, phone, 'esc');
    await check('closed');
    expect(bad).toEqual([]);
  });
