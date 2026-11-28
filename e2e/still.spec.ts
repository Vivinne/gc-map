/*
 * Layer 5.2: opening, closing, changing, folding a panel or going back moves nothing else on the screen (R8).
 * Every frame of the step, from before it until the page is at rest, the parts outside the panel (rail buttons,
 * search box, Category button, zoom buttons, scale bar, source line) are measured; they must stay where they were.
 * The only movement allowed: a phone sheet folded or opened again moves the scale bar and the source line (E2).
 * Steps that must not move the map are also checked for the map itself (its markers and its view).
 */
import { test, type Page } from '@playwright/test';
import { PARK, RECIPES, act, expect, fresh, rest } from './support/site';

/** [name, screen to start on, step, may the map move] */
const DESKTOP: [string, string, string, boolean][] = [
  ['Search from the rail', 'map', 'railSearch', false],
  ['Category from the rail', 'map', 'railCategory', false],
  ['Search over Category', 'category-plain', 'railSearch', false],
  ['× on results (in the box)', 'results-small', 'boxClear', false],
  ['Esc on a card', 'card-list', 'esc', false],
  ['\uff1c from a card', 'card-list', 'back', true],
  ['fold the panel', 'card-list', 'railFold', false],
  ['open the folded panel', 'card-list:folded', 'railFold', false],
  ['a row opens a card', 'results-small', 'row', true],
  ['a tag opens its list', 'category-plain', 'tag', true],
  ['the search box clear', 'typing-preview', 'boxClear', false],
  ['Other Possible Outcomes', 'results-more', 'moreClose', true],
];
const PHONE: [string, string, string, boolean][] = [
  ['Category from the box', 'map', 'categoryBtn', false],
  ['the search box', 'map', 'clickBox', false],
  ['× on results', 'results-small', 'close', false],
  ['Esc on a card', 'card-list', 'esc', false],
  ['\uff1c from a card', 'card-list', 'back', true],
  ['a row opens a card', 'results-small', 'row', true],
  ['a tag opens its list', 'category-plain', 'tag', true],
  ['fold the sheet', 'card-list', 'dragSheet', false],
];

/** Starts measuring every frame; the returned function stops and gives back every frame's boxes */
async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { frames: string[][]; going: boolean };
    w.frames = [];
    w.going = true;
    const sel = ['nav.rail button', '.topbar form.sbox', '.topbar .cat-btn', '.ctrls button', '.scale', '.credit'];
    const tick = () => {
      if (!w.going) return;
      const f: string[] = [];
      for (const s of sel)
        document.querySelectorAll(s).forEach((e, i) => {
          const r = e.getBoundingClientRect();
          // the scale bar's length follows the map; its place is its right and bottom edges
          if (s === '.scale') f.push(`${s}#${i} ${r.left < innerWidth / 2 ? `left ${r.left.toFixed(1)}` : `right ${r.right.toFixed(1)}`},${r.bottom.toFixed(1)} -`);
          else f.push(`${s}#${i} ${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        });
      const mk = [...document.querySelectorAll('svg.overlay .mk')].slice(0, 5).map((e) => {
        const r = e.getBoundingClientRect();
        return `mark:${e.getAttribute("data-key")} ${r.x.toFixed(1)},${r.y.toFixed(1)} -`;
      });
      w.frames.push([...f, ...mk]);
      requestAnimationFrame(tick);
    };
    tick();
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { frames: string[][]; going: boolean };
      w.going = false;
      return w.frames;
    });
}

for (const device of ['desktop', 'phone'] as const)
  for (const [name, from, step, mapMoves] of device === 'desktop' ? DESKTOP : PHONE)
    test(`${device}: ${name} moves nothing else`, async ({ page, isMobile }) => {
      test.skip((device === 'phone') !== isMobile, 'other device');
      await fresh(page);
      for (const s of RECIPES[from]!) await act(page, isMobile, s);
      if (!isMobile) await page.mouse.move(PARK.x, PARK.y);
      const m0 = new URL(page.url()).searchParams.get('m');
      const stop = await watch(page);
      await act(page, isMobile, step);
      await rest(page);
      const frames = await stop();
      // compared by part: a part present in two frames must be at the same place in both
      const at = (f: string[]) => new Map(f.map((x) => { const i = x.lastIndexOf(' ', x.lastIndexOf(' ') - 1); return [x.slice(0, i), x.slice(i + 1)] as const; }));
      const first = at(frames[0]!);
      const moved = new Set<string>();
      for (const f of frames.map(at))
        for (const [what, where] of f) {
          const was = first.get(what);
          if (was === undefined || was === where) continue;
          if (what.startsWith('mark') && mapMoves) continue;
          // E2: a phone sheet folded moves the scale bar and the source line
          if (isMobile && step === 'dragSheet' && (what.startsWith('.scale#0') || what.startsWith('.credit#0'))) continue;
          moved.add(`${what}: ${was} → ${where}`);
        }
      expect([...moved], `${frames.length} frames`).toEqual([]);
      if (!mapMoves) expect(new URL(page.url()).searchParams.get('m'), 'the map stays').toBe(m0);
    });
