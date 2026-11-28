/*
 * Layer 5.1 layout (gc/test-plan.md 5.1, appendix E) on every screen at every size: the floating parts (rail, panel,
 * search box, zoom buttons, scale bar, source line, tile notice) never overlap or leave the screen, keep their places
 * and gaps, nothing inside the panel is cut, overlaps or ends in "…", the interface font is in. Phones: the three sheet
 * heights, and the keyboard up. Every screen's boxes are recorded for the old/new comparison.
 */
import { test, type Page } from '@playwright/test';
import { expectCleanLayout } from '../playwright/checks';
import { PARK, RECIPES, act, expect, fresh, record } from './support/site';

const DESKTOP = [[1024, 700], [1280, 800], [1440, 900], [1920, 900], [901, 700]] as const;
const PHONE = [[320, 568], [360, 740], [375, 667], [393, 660], [430, 739], [667, 375], [899, 700]] as const;
const SCREENS = ['map', 'typing-long', 'typing-recent', 'typing-preview', 'typing-none', 'results-small', 'results-countries', 'results-more', 'category-plain', 'tag', 'group', 'card-list'];

/** The floating parts now on screen, as page boxes */
function parts(page: Page) {
  return page.evaluate(() => {
    const box = (e: Element | null) => {
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    };
    const credit = document.querySelector('.credit');
    let text = null;
    if (credit && getComputedStyle(credit).visibility !== 'hidden') {
      const range = document.createRange();
      range.selectNodeContents(credit);
      const r = range.getBoundingClientRect();
      text = { x: r.x, y: r.y, w: r.width, h: r.height, lines: range.getClientRects().length };
    }
    return {
      rail: box(document.querySelector('nav.rail')),
      panel: box(document.querySelector('main section.panel:not(.leave *)')),
      sheet: document.querySelector('main section.panel.sheet:not(.leave *)')?.className.match(/\b(fold|half|full)\b/)?.[1] ?? '',
      topbar: box(document.querySelector('.topbar')),
      box: box(document.querySelector('.topbar form.sbox')),
      category: box(document.querySelector('.topbar .cat-btn')),
      ctrls: box(document.querySelector('.ctrls')),
      scale: box(document.querySelector('.scale')),
      credit: text,
      tiles: box(document.querySelector('.map-tiles')),
      font: document.fonts.check('16px Archivo'),
      hint: (() => {
        const i = document.querySelector('input[type=search]') as HTMLInputElement | null;
        if (!i || i.value || !i.clientWidth) return null;
        const s = getComputedStyle(i);
        const c = document.createElement('canvas').getContext('2d')!;
        c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        return { need: c.measureText(i.placeholder).width, have: i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) };
      })(),
      vw: innerWidth,
      vh: innerHeight,
    };
  });
}
type Parts = Awaited<ReturnType<typeof parts>>;
type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
const r = Math.round;

/** Appendix E and R10 for these parts; returns what is wrong */
function problems(p: Parts, mobile: boolean): string[] {
  const out: string[] = [];
  const named = Object.entries({ rail: p.rail, panel: p.panel, topbar: p.topbar, ctrls: p.ctrls, scale: p.scale, credit: p.credit, tiles: p.tiles }).filter((e): e is [string, Box] => !!e[1]);
  for (const [n, b] of named) if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > p.vw + 0.5 || b.y + b.h > p.vh + 0.5) out.push(`${n} leaves the screen`);
  for (let i = 0; i < named.length; i++)
    for (let k = i + 1; k < named.length; k++) {
      const [a, A] = named[i]!, [b, B] = named[k]!;
      // E2: a phone sheet at half or full height covers the scale bar and the source line
      if (mobile && p.sheet && p.sheet !== 'fold' && [a, b].includes('panel') && [a, b].some((n) => n === 'scale' || n === 'credit')) continue;
      if (hit(A, B)) out.push(`${a} overlaps ${b}`);
    }
  if (!p.font) out.push('interface font not loaded');
  if (p.hint && p.hint.need > p.hint.have + 0.5) out.push(`search hint cut (needs ${r(p.hint.need)} px, has ${r(p.hint.have)} px)`);
  if (p.credit && p.credit.lines !== 1) out.push(`source line on ${p.credit.lines} lines`);
  if (!mobile) {
    if (p.rail && (r(p.rail.w) !== 56 || r(p.rail.x) !== 0)) out.push(`rail ${r(p.rail.x)}/${r(p.rail.w)}`);
    if (p.panel && (r(p.panel.x) !== 72 || r(p.panel.y) !== 16 || r(p.panel.w) !== 380 || p.panel.y + p.panel.h > p.vh - 16 + 0.5)) out.push(`panel at ${r(p.panel.x)},${r(p.panel.y)} ${r(p.panel.w)} wide, bottom ${r(p.panel.y + p.panel.h)}`);
    if (p.ctrls && (r(p.vw - p.ctrls.x - p.ctrls.w) !== 16 || r(p.vh - p.ctrls.y - p.ctrls.h) !== 24)) out.push('zoom buttons not 16 / 24 px from the corner (E1)');
    if (p.ctrls && p.scale && (r(p.ctrls.x - p.scale.x - p.scale.w) !== 16 || r(p.scale.y + p.scale.h) !== r(p.ctrls.y + p.ctrls.h))) out.push('scale bar not 16 px left of the zoom buttons on their bottom line (E1)');
  } else {
    if (p.topbar && (r(p.topbar.x) !== 12 || r(p.vw - p.topbar.x - p.topbar.w) !== 12)) out.push(`search box row ${r(p.topbar.x)} / ${r(p.vw - p.topbar.x - p.topbar.w)} from the sides`);
    if (p.box && p.category && (r(p.box.y) !== r(p.category.y) || r(p.box.h) !== r(p.category.h))) out.push('search box and Category button not on one line');
    if (p.scale && p.credit && (!p.sheet || p.sheet === 'fold') && Math.abs(p.scale.y + p.scale.h - (p.credit.y + p.credit.h)) > 1.5) out.push('scale bar and source line not on one bottom line');
  }
  return out;
}

async function look(page: Page, mobile: boolean, label: string, bad: string[], info: { project: { name: string } }) {
  if (!mobile) await page.mouse.move(PARK.x, PARK.y);
  const p = await parts(page);
  for (const x of problems(p, mobile)) bad.push(`${label}: ${x}`);
  const panel = page.locator('main section.panel:not(.leave *)');
  if (await panel.count()) await expectCleanLayout(panel, { inside: '.rm-x' }).catch((e: Error) => bad.push(`${label}: inside the panel: ${e.message.split('\n').filter((l) => /overlap|sticks|cut|ends/.test(l)).join('; ')}`));
  const round = (b: unknown) => (b && typeof b === 'object' ? Object.fromEntries(Object.entries(b as Record<string, number>).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v) : v])) : b);
  record({ project: info.project.name, test: 'look', step: label, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, round(v)])) });
}

for (const device of ['desktop', 'phone'] as const)
  for (const [w, h] of device === 'desktop' ? DESKTOP : PHONE)
    test(`${device} ${w}×${h}: every screen`, async ({ page, isMobile }, info) => {
      test.skip((device === 'phone') !== isMobile, 'other device');
      test.setTimeout(10 * 60 * 1000);
      await page.setViewportSize({ width: w, height: h });
      const bad: string[] = [];
      for (const s of [...SCREENS, ...(isMobile ? [] : ['results-small:folded'])]) {
        await fresh(page);
        for (const st of s === 'typing-long' ? ['clickBox', 'type:vil'] : RECIPES[s]!) await act(page, isMobile, st);
        await look(page, isMobile, `${w}×${h} ${s}`, bad, info);
        if (isMobile && (s === 'card-list' || s === 'results-countries')) {
          for (const [label, dy] of [['folded sheet', 90], ['half sheet', -90], ['full sheet', -90]] as const) {
            await act(page, true, 'none');
            const head = (await page.locator('main section.panel:not(.leave *) .p-head.drag').boundingBox())!;
            await page.mouse.move(head.x + 40, head.y + 8);
            await page.mouse.down();
            await page.mouse.move(head.x + 40, head.y + 8 + dy, { steps: 5 });
            await page.mouse.up();
            await page.waitForTimeout(400);
            await look(page, true, `${w}×${h} ${s} ${label}`, bad, info);
          }
        }
        if (isMobile && s.startsWith('typing')) {
          // the keyboard up: the box and what it lists stay in the part of the screen left
          await page.setViewportSize({ width: w, height: Math.round(h - Math.min(300, h / 2)) });
          await page.waitForTimeout(400);
          const p = await parts(page);
          if (p.box && p.box.y + p.box.h > p.vh) bad.push(`${w}×${h} ${s} keyboard up: search box under the keyboard`);
          if (p.panel && p.panel.y + p.panel.h > p.vh + 0.5) bad.push(`${w}×${h} ${s} keyboard up: list under the keyboard`);
          await page.setViewportSize({ width: w, height: h });
        }
      }
      // known, waiting for the user (gc/restructure-progress.md): T8-1 Category chips cut at 320 px, T8-2 search hint cut,
      // T8-3 a long list under the phone search box covers the top of the scale bar
      const known = (x: string) => (w === 320 && /category-plain: inside the panel: .*chip/.test(x)) || /search hint cut/.test(x) || /typing-[a-z]+: panel overlaps scale/.test(x);
      for (const x of bad.filter(known)) info.annotations.push({ type: 'known', description: x });
      expect(bad.filter((x) => !known(x))).toEqual([]);
    });

test('T8-1: at 320 px the Category chips fit their panel', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone');
  test.fail(true, 'T8-1');
  await page.setViewportSize({ width: 320, height: 568 });
  await fresh(page);
  await act(page, true, 'category');
  await expectCleanLayout(page.locator('main section.panel:not(.leave *)'));
});

test('T8-3: a long list under the phone search box stops above the scale bar', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone');
  test.fail(true, 'T8-3');
  await page.setViewportSize({ width: 393, height: 660 });
  await fresh(page);
  await act(page, true, 'clickBox');
  await act(page, true, 'type:vil');
  const p = await parts(page);
  expect(p.panel!.y + p.panel!.h).toBeLessThanOrEqual(p.scale!.y);
});

test('T8-2: on a 360 px phone the search hint fits the box', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone');
  test.fail(true, 'T8-2');
  await page.setViewportSize({ width: 360, height: 740 });
  await fresh(page);
  const p = await parts(page);
  expect(p.hint!.need).toBeLessThanOrEqual(p.hint!.have);
});
