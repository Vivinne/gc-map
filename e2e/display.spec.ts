/*
 * Flicker and abnormal display (user, 2026-11-30): for each kind of use, watched while it happens.
 * - Blink: a map name, a mark, a panel, the search box or the rail is taken away and put back within 250 ms, or fades
 *   out and back in within 250 ms.
 * - Flash: a drawn frame differs from the frames before and after it while those two match (the screen jumps and
 *   comes back), read from the browser's own paint frames (screencast).
 * - Layout shift: anything moves by itself (CLS above 0.01).
 * - The loading screen hands over to the app with the search box in the same place, and nothing blinks.
 * - Afterwards nothing is wrong on screen: no blank page, no map of size 0, no open panel with nothing in it, no
 *   loading line left, no error page, the font is in, the page did not reload by itself, no script errors
 *   (with appendix D of the test plan).
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { ACTIONS, act, fresh, problems, rest } from './support/site';

/** Watches what is taken away and put back, and fading; runs before the page's own scripts */
function watch() {
  const w = window as unknown as { __blinks: string[]; __gone: Map<string, number>; __shift: number };
  w.__blinks = [];
  w.__gone = new Map();
  w.__shift = 0;
  const key = (n: Node): string | null => {
    if (!(n instanceof Element)) return null;
    if (n.matches('section.panel')) return `panel ${n.getAttribute('aria-label') ?? ''}`;
    if (n.matches('.topbar, nav.rail, .ctrls, .scale, .credit')) return n.className.toString().split(' ')[0]!;
    const t = n.matches('text.mk-label') ? n : n.querySelector?.('text.mk-label');
    if (t) return `name ${t.textContent}`;
    if (n.closest('svg.overlay') && n.matches('.mk')) return `mark ${n.getAttribute('data-key') ?? n.querySelector('title')?.textContent ?? ''}`;
    return null;
  };
  const obs = new MutationObserver((ms) => {
    const now = performance.now();
    for (const m of ms) {
      for (const n of m.removedNodes) { const k = key(n); if (k) w.__gone.set(k, now); }
      for (const n of m.addedNodes) {
        const k = key(n);
        if (!k || !w.__gone.has(k)) continue;
        const gap = now - w.__gone.get(k)!;
        // the same thing back in the same moment is a re-render that never reaches the screen
        if (gap >= 12 && gap < 250) w.__blinks.push(`${k} gone ${Math.round(gap)} ms`);
        w.__gone.delete(k);
      }
    }
  });
  const start = () => obs.observe(document.body, { subtree: true, childList: true });
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
  // fades: opacity down to nearly nothing and back up within 250 ms, for the panels, the search box, names and marks
  // only what was fully shown first counts: a panel sliding in from nothing is its opening, not a blink
  const low = new Map<Element, number>();
  const shown = new WeakSet<Element>();
  const tick = () => {
    const now = performance.now();
    for (const e of document.querySelectorAll('section.panel, .topbar, nav.rail, svg.overlay text.mk-label')) {
      const o = Number(getComputedStyle(e).opacity);
      if (o > 0.9 && !low.has(e)) shown.add(e);
      if (o < 0.1 && shown.has(e) && !low.has(e)) low.set(e, now);
      else if (o > 0.9 && low.has(e)) {
        const gap = now - low.get(e)!;
        if (gap < 250 && e.isConnected) w.__blinks.push(`${key(e) ?? e.className} faded ${Math.round(gap)} ms`);
        low.delete(e);
      }
    }
    // map names overlapping each other (T11-1): their boxes cross by more than 2 px each way
    const boxes = [...document.querySelectorAll('svg.overlay text.mk-label')].map((t) => ({ n: t.textContent ?? '', r: t.getBoundingClientRect() })).filter((x) => x.r.width > 0);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!.r, c = boxes[j]!.r;
        const ox = Math.min(a.right, c.right) - Math.max(a.left, c.left), oy = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
        const k = `overlap: ${boxes[i]!.n} / ${boxes[j]!.n}`;
        if (ox > 2 && oy > 2 && !w.__blinks.includes(k)) w.__blinks.push(k);
      }
    // the map's marks leaving the screen during one camera move and coming back (T11-3): most of the marks in sight
    // go out of it, and those same marks are back within 1.5 s (a pan to somewhere else brings other marks: not this).
    // Counted by building, so buildings merging into a number point as the map zooms out have not left
    const r = innerWidth, b = innerHeight;
    const marks = new Set([...document.querySelectorAll('svg.overlay .mk.dot, svg.overlay .mk.num')].filter((m) => { const q = m.getBoundingClientRect(); const x = q.x + q.width / 2, y = q.y + q.height / 2; return x > 0 && y > 0 && x < r && y < b; }).flatMap((m) => (m.getAttribute('data-key') ?? '').split('~')));
    seen.push([now, marks]);
    while (seen.length && now - seen[0]![0] > 1500) seen.shift();
    const before = seen.reduce((a, v) => (v[1].size > a.size ? v[1] : a), new Set<string>());
    if (dip === null && before.size >= 6 && [...before].filter((k) => marks.has(k)).length <= before.size / 3) dip = { at: now, keys: before };
    if (dip && now - dip.at > 1500) dip = null;
    if (dip && [...dip.keys].filter((k) => marks.has(k)).length >= dip.keys.size * 0.7) { w.__blinks.push(`view: marks left the screen for ${Math.round(now - dip.at)} ms (${dip.keys.size} in sight before)`); dip = null; }
    requestAnimationFrame(tick);
  };
  const seen: [number, Set<string>][] = [];
  let dip: { at: number; keys: Set<string> } | null = null;
  // one camera move at a time (2026-12-02): a press, a key or a new page size starts afresh, so two steps in a row
  // (a card zooming in, then \uff1c zooming out) or a keyboard shrinking the page are not taken for marks that left
  const restart = () => {
    seen.length = 0;
    dip = null;
  };
  for (const e of ['pointerdown', 'keydown', 'resize']) addEventListener(e, restart, { capture: true });
  requestAnimationFrame(tick);
  new PerformanceObserver((l) => { for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
}

/** The browser's paint frames, small, while the step runs */
async function frames(page: Page) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const got: { t: number; data: string }[] = [];
  cdp.on('Page.screencastFrame', (f) => {
    got.push({ t: f.metadata.timestamp ?? 0, data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 240, maxHeight: 240, everyNthFrame: 1 });
  return async () => {
    await cdp.send('Page.stopScreencast').catch(() => {});
    await cdp.detach().catch(() => {});
    return got;
  };
}

/** Frames that jump away and come straight back (they differ from both neighbours, which match), measured in a page of their own */
async function flashes(viewer: Page, got: { t: number; data: string }[]) {
  if (got.length < 3) return [];
  return viewer.evaluate(async (list) => {
    const grey: Float32Array[] = [];
    for (const f of list) {
      const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${f.data}`)).blob());
      const c = new OffscreenCanvas(80, Math.max(1, Math.round((80 * img.height) / img.width)));
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const v = new Float32Array(d.length / 4);
      for (let i = 0; i < v.length; i++) v[i] = 0.3 * d[i * 4]! + 0.59 * d[i * 4 + 1]! + 0.11 * d[i * 4 + 2]!;
      grey.push(v);
    }
    const diff = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i]! - b[i]!); return s / a.length; };
    const out: string[] = [];
    for (let i = 1; i < grey.length - 1; i++) {
      const a = diff(grey[i - 1]!, grey[i]!), b = diff(grey[i]!, grey[i + 1]!), c = diff(grey[i - 1]!, grey[i + 1]!);
      const ms = (list[i + 1]!.t - list[i - 1]!.t) * 1000;
      if (a > 6 && b > 6 && c < Math.min(a, b) / 3 && ms < 250) out.push(`frame ${i}: away ${a.toFixed(1)}, back ${b.toFixed(1)}, ${Math.round(ms)} ms`);
    }
    return out;
  }, got);
}

/** What is wrong on screen once the step is over */
async function wrong(page: Page, mobile: boolean) {
  const out = await problems(page, mobile);
  out.push(
    ...(await page.evaluate(() => {
      const o: string[] = [];
      const app = document.querySelector('.app:not(.boot-phone)');
      if (!app) o.push('no app on the page');
      const c = document.querySelector('.map-canvas canvas');
      const r = c?.getBoundingClientRect();
      if (!document.querySelector('.map-down') && (!r || r.width < 50 || r.height < 50)) o.push('the map is not drawn');
      for (const p of document.querySelectorAll('section.panel')) {
        const body = p.querySelector('.p-body');
        if (body && body.getBoundingClientRect().height > 0 && !(body.textContent || '').trim()) o.push(`panel "${p.getAttribute('aria-label')}" open with nothing in it`);
      }
      if (document.querySelector('.boot')) o.push('the loading screen is still there');
      if (!document.fonts.check('14px "Archivo Variable"')) o.push('the font is not in');
      return o;
    })),
  );
  return out;
}

/** Map names and marks: checked on their own, over every kind of use in one go (T11-1) */
const NAME_BLINK = /^(name |mark |overlap: )/;
/** The marks leaving the screen during a camera move and coming back: known, in the old version too (T11-3) */
const VIEW_LEAVES = /^view: /;

interface Use { name: string; phone?: boolean; desktop?: boolean; setup?: string[]; run: (p: Page, mobile: boolean) => Promise<void> }
const USES: Use[] = [
  { name: 'standing still', run: async (p) => p.waitForTimeout(3000) },
  { name: 'dragging the map', run: async (p, m) => { for (let i = 0; i < 4; i++) await act(p, m, 'dragMap'); } },
  { name: 'zooming with + and the wheel', desktop: true, run: async (p, m) => { await act(p, m, 'zoomIn'); await act(p, m, 'wheel'); await act(p, m, 'zoomOut'); } },
  { name: 'zooming with a double tap', phone: true, run: async (p) => { const v = p.viewportSize()!; await p.touchscreen.tap(v.width / 2, v.height / 2); await p.touchscreen.tap(v.width / 2, v.height / 2); await rest(p); } },
  { name: 'opening cards from the map', setup: ['zoomTo'], run: async (p, m) => { for (let i = 0; i < 2; i++) if (await ACTIONS.mapDot!.can(p, m)) await act(p, m, 'mapDot'); await act(p, m, 'close'); } },
  { name: 'typing and sending a search', run: async (p, m) => { await act(p, m, 'clickBox'); for (const ch of 'palladio') await p.keyboard.type(ch, { delay: 90 }); await p.keyboard.press('Enter'); await rest(p); } },
  { name: 'a result, its card, \uff1c, ×', run: async (p, m) => { for (const s of ['clickBox', 'search:villa', 'row', 'back', 'esc']) await act(p, m, s); } },
  { name: 'Category, a tag, a row, \uff1c', run: async (p, m) => { for (const s of ['category', 'tag', 'row', 'back']) await act(p, m, s); } },
  { name: 'a number point and its list', run: async (p, m) => { for (const s of ['mapNum', 'row', 'back', 'close']) await act(p, m, s); } },
  { name: 'the phone sheet: dragged and pressed', phone: true, run: async (p, m) => { for (const s of ['clickBox', 'search:baroque', 'dragSheet']) await act(p, m, s); const h = (await p.locator('section.panel.m.sheet .p-head.drag').boundingBox())!; await p.touchscreen.tap(h.x + h.width / 2, h.y + 6); await rest(p); await p.touchscreen.tap(h.x + h.width / 2, h.y + 6); await rest(p); } },
  { name: 'the keyboard going up and down', phone: true, run: async (p, m) => { const v = p.viewportSize()!; await act(p, m, 'clickBox'); for (let i = 0; i < 3; i++) { await p.setViewportSize({ width: v.width, height: v.height - 300 }); await p.waitForTimeout(400); await p.setViewportSize(v); await p.waitForTimeout(400); } } },
  { name: 'folding and opening the desktop panel', desktop: true, run: async (p, m) => { for (const s of ['clickBox', 'search:palladio', 'railSearch', 'railSearch']) await act(p, m, s); } },
  { name: 'leaving for another app and coming back', run: async (p) => { const cdp = await p.context().newCDPSession(p); for (let i = 0; i < 2; i++) { await cdp.send('Page.setWebLifecycleState', { state: 'frozen' }); await p.waitForTimeout(500); await cdp.send('Page.setWebLifecycleState', { state: 'active' }); await p.waitForTimeout(800); } await cdp.detach(); } },
  { name: 'turning the phone', phone: true, run: async (p) => { const v = p.viewportSize()!; await p.setViewportSize({ width: v.height, height: v.width }); await p.waitForTimeout(800); await p.setViewportSize(v); await p.waitForTimeout(800); } },
  { name: 'reloading on a card', run: async (p, m) => { for (const s of ['clickBox', 'search:villa', 'row', 'reload']) await act(p, m, s); } },
];

for (const u of USES)
  test(`display: ${u.name}`, async ({ page, isMobile, browser }) => {
    test.skip((u.phone && !isMobile) || (u.desktop && isMobile), 'other device');
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(watch);
    await fresh(page);
    for (const s of u.setup ?? []) await act(page, isMobile, s);
    let loads = 0;
    page.on('load', () => loads++);
    await page.evaluate(() => { const w = window as unknown as { __blinks: string[]; __shift: number }; w.__blinks = []; w.__shift = 0; });
    const stop = await frames(page);
    await u.run(page, isMobile);
    await page.waitForTimeout(600);
    const got = await stop();
    const seen = await page.evaluate(() => { const w = window as unknown as { __blinks: string[]; __shift: number }; return { blinks: w.__blinks, shift: w.__shift }; });
    const viewer = await browser.newPage();
    const flash = await flashes(viewer, got);
    await viewer.close();
    expect.soft(seen.blinks.filter((b) => !NAME_BLINK.test(b) && !VIEW_LEAVES.test(b)), 'blinks').toEqual([]);
    expect.soft(flash, 'flashes').toEqual([]);
    expect.soft(seen.shift, 'layout shift').toBeLessThanOrEqual(0.01);
    expect.soft(await wrong(page, isMobile), 'wrong on screen').toEqual([]);
    expect.soft(loads, 'reloaded by itself').toBe(u.name.startsWith('reloading') ? 1 : 0);
    expect(errors, 'script errors').toEqual([]);
  });

test('display: the loading screen hands over to the app with nothing moved or blinking', async ({ page, isMobile, browser }) => {
  test.setTimeout(120_000);
  // the app's code arrives late, as on a slow phone, so the loading screen stays up for a while (the styles come at once:
  // the browser waits for them before it draws anything)
  await page.route('**/_next/static/chunks/*.js', async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue(); });
  await page.addInitScript(watch);
  const at: Record<string, { x: number; y: number; w: number; h: number } | null> = {};
  const place = (sel: string) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
  const stop0 = { fn: null as null | (() => Promise<{ t: number; data: string }[]>) };
  stop0.fn = await frames(page);
  await page.goto('./', { waitUntil: 'commit' });
  await page.waitForSelector('.boot');
  if (isMobile) {
    await expect(page.locator('.boot-phone .sbox')).toBeVisible();
    at.box = await place('.boot-phone .sbox');
    at.cat = await place('.boot-phone .cat-btn');
  }
  await page.waitForFunction(() => !!document.querySelector('.map-canvas canvas') && !document.querySelector('.boot'), null, { timeout: 60_000 });
  await rest(page);
  const got = await stop0.fn();
  if (isMobile) {
    // the app's own box and button stand exactly where the loading screen drew them
    expect(await place('.topbar .sbox')).toEqual(at.box);
    expect(await place('.topbar .cat-btn')).toEqual(at.cat);
  }
  const seen = await page.evaluate(() => { const w = window as unknown as { __blinks: string[]; __shift: number }; return { blinks: w.__blinks, shift: w.__shift }; });
  const viewer = await browser.newPage();
  const flash = await flashes(viewer, got);
  await viewer.close();
  expect.soft(seen.blinks.filter((b) => !NAME_BLINK.test(b) && !VIEW_LEAVES.test(b)), 'blinks').toEqual([]);
  expect.soft(flash, 'flashes').toEqual([]);
  expect.soft(seen.shift, 'layout shift').toBeLessThanOrEqual(0.01);
  expect(await wrong(page, isMobile)).toEqual([]);
});

// T11-1 (fixed 2026-11-30, user): while the map moves or a panel opens, a map name vanished for 15-250 ms and came back
// (the old version did too). Names now stay as they are while the map moves and are placed afresh when it stops.
async function sweep(page: Page, isMobile: boolean, kind: RegExp) {
  await page.addInitScript(watch);
  await fresh(page);
  const blinks: string[] = [];
  for (const u of USES.filter((x) => !x.name.startsWith('reloading') && !((x.phone && !isMobile) || (x.desktop && isMobile)))) {
    await fresh(page);
    for (const s of u.setup ?? []) await act(page, isMobile, s);
    await page.evaluate(() => ((window as unknown as { __blinks: string[] }).__blinks = []));
    await u.run(page, isMobile);
    await page.waitForTimeout(600);
    blinks.push(...(await page.evaluate(() => (window as unknown as { __blinks: string[] }).__blinks)).filter((b) => kind.test(b)).map((b) => `${u.name}: ${b}`));
  }
  return blinks;
}

// T11-1 (user, 2026-12-01): names never overlap; each frame places the names already shown first, so few vanish
// and come back. A name can still give way for a moment when two shown names meet (about 3 on a desktop and 7 on a
// phone over all these uses, each under 150 ms): allowed up to 12, none of 250 ms or more
test('display: map names never overlap and rarely blink (T11-1, 2026-12-01)', async ({ page, isMobile }) => {
  test.setTimeout(240_000);
  const seen = await sweep(page, isMobile, NAME_BLINK);
  expect(seen.filter((b) => b.includes('overlap: '))).toEqual([]);
  const blinks = seen.filter((b) => !b.includes('overlap: '));
  expect(blinks.length, blinks.join('\n')).toBeLessThanOrEqual(12);
});

// T11-3 (fixed 2026-11-30, user): some long camera moves (for example \uff1c from a card back to a number point's list)
// swung the buildings off the screen and back (the old version too). Long moves now take the fly path.
test('display: a camera move keeps the buildings in sight (T11-3, fixed 2026-11-30)', async ({ page, isMobile }) => {
  test.setTimeout(240_000);
  expect(await sweep(page, isMobile, VIEW_LEAVES)).toEqual([]);
});
