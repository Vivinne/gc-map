/* F5 map, layer 2: the map alone with offline basemap and street tiles served by the test (gc/test-modules.md, map). */
import { expect, test } from '@playwright/experimental-ct-react';
import { expectAccessible, expectPressFeedback } from '../../../playwright/checks';
import { andRest, mapReady, marks, streetTiles } from '../../../playwright/map';
import { BUILDINGS, BY_ID, ERAS, ERA_ORDER } from '../../data';
import { MapStory } from './map.story';

// five buildings far apart (five countries), and the free part of the map a desktop panel leaves
const SPREAD = [...new Map(BUILDINGS.map((b) => [b.nation, b])).values()].slice(0, 5).map((b) => b.id);
const DESK = { top: 0, right: 48, bottom: 0, left: 452 };
// phone: the search box on top, a half-screen sheet below
const PHONE = { top: 64, right: 0, bottom: 330, left: 0 };

test.beforeEach(async ({ page }) => {
  await streetTiles(page, 'ok');
});

test.describe('map (F5)', () => {
  test('markers are drawn and clickable before the map library arrives (P2)', async ({ mount, page }) => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(/maplibre-gl/, async (r) => (await held, r.continue()));
    await mount(<MapStory />);
    const dot = page.locator('.map-early svg.overlay circle.mk.dot').first();
    await expect(dot).toBeVisible();
    const id = await dot.getAttribute('data-key');
    await dot.click();
    expect(await page.evaluate(() => window.mapTest.events)).toContain(`select:${id}`);
    release();
    await mapReady(page);
    await expect(page.locator('.map-early')).toHaveCount(0);
  });

  test('ready once, then the view each time the map stops', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    await andRest(page, () => page.getByRole('button', { name: 'Zoom in' }).click());
    const ev = await page.evaluate(() => window.mapTest.events);
    expect(ev.filter((e) => e === 'ready')).toHaveLength(1);
    const zooms = ev.filter((e) => e.startsWith('view:')).map((e) => Number(e.slice(5)));
    expect(zooms.at(-1)! - zooms.at(-2)!).toBeCloseTo(1, 1);
  });

  test('no WebGL: the fallback page, "fail" reported, no zoom buttons or scale bar', async ({ mount, page }) => {
    await page.evaluate(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return /webgl/.test(kind) ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof get;
    });
    await mount(<MapStory />);
    await expect(page.locator('.map-fail .fallback-test')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.mapTest.events)).toContain('fail');
    await expect(page.locator('.ctrls, .scale')).toHaveCount(0);
  });

  test('street tiles fail: notice with Retry; Retry asks again and the notice goes', async ({ mount, page }) => {
    await streetTiles(page, 'fail');
    await mount(<MapStory start={{ lng: 12.49, lat: 41.89, zoom: 8 }} />);
    const notice = page.locator('.map-tiles');
    await expect(notice).toContainText("Map detail didn't load.", { timeout: 15000 });
    await expectPressFeedback(page, notice.getByRole('button', { name: 'Retry' }));
    await streetTiles(page, 'ok');
    await notice.getByRole('button', { name: 'Retry' }).click();
    await expect(notice).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(notice).toHaveCount(0);
  });

  test('street tiles that never come count as failed after 10 s (zoom 6 and closer only)', async ({ mount, page }) => {
    test.slow();
    await streetTiles(page, 'slow');
    await mount(<MapStory start={{ lng: 12.49, lat: 41.89, zoom: 8 }} />);
    await mapReady(page);
    await expect(page.locator('.map-tiles')).toHaveCount(0);
    await expect(page.locator('.map-tiles')).toBeVisible({ timeout: 12000 });
  });

  // T4-1 (user, 2026-11-28): the notice shows only at zoom 6 or closer, where street detail is drawn
  test('tile server not answering: no notice on the Europe view; it shows once the map is at zoom 6, and goes when it is back out', async ({ mount, page }) => {
    await streetTiles(page, 'fail');
    await mount(<MapStory />);
    await mapReady(page);
    await page.waitForTimeout(1000);
    await expect(page.locator('.map-tiles')).toHaveCount(0);
    await andRest(page, () => page.evaluate(() => window.mapTest.map()!.moveTo({ lng: 12.49, lat: 41.89, zoom: 7 })));
    await expect(page.locator('.map-tiles')).toBeVisible();
    await andRest(page, () => page.evaluate(() => window.mapTest.map()!.moveTo({ lng: 12.49, lat: 41.89, zoom: 4 })));
    await expect(page.locator('.map-tiles')).toHaveCount(0);
  });
});

test.describe('camera (F5a)', () => {
  test('framing: every building inside the free part, each standing alone', async ({ mount, page, isMobile }) => {
    const PANEL = isMobile ? PHONE : DESK;
    await mount(<MapStory ids={SPREAD} searched compact={isMobile} padding={PANEL} />);
    await mapReady(page);
    await andRest(page, () => page.evaluate((ids) => window.mapTest.map()!.fitTo(window.mapTest.pick(ids)), SPREAD));
    const m = await marks(page);
    const vw = page.viewportSize()!;
    for (const id of SPREAD) {
      const d = m.dots[id];
      expect(d, `${id} stands alone`).toBeTruthy();
      expect(d!.x).toBeGreaterThan(PANEL.left);
      expect(d!.x).toBeLessThan(vw.width - PANEL.right);
      expect(d!.y).toBeGreaterThan(PANEL.top);
      expect(d!.y).toBeLessThan(vw.height - PANEL.bottom);
    }
    expect(await page.evaluate((ids) => window.mapTest.map()!.framed(window.mapTest.pick(ids)), SPREAD)).toBe(true);
  });

  test('opening a building already shown alone, its halo clear of every other marker: it moves to the middle of the free part, the zoom stays', async ({ mount, page, isMobile }) => {
    const PANEL = isMobile ? PHONE : DESK;
    await mount(<MapStory compact={isMobile} padding={PANEL} />);
    await mapReady(page);
    const m = await marks(page);
    const vw = page.viewportSize()!;
    // every other dot and number point at least the halo's clearance (32 px) away (user, 2026-12-02)
    const clear = (d: { x: number; y: number }) =>
      Object.values(m.dots).every((o) => o === d || Math.hypot(o.x - d.x, o.y - d.y) >= 32) && m.nums.every((o) => Math.hypot(o.x - d.x, o.y - d.y) >= 48);
    const id = Object.entries(m.dots).find(([, d]) => clear(d) && d.x > PANEL.left + 40 && d.x < vw.width - PANEL.right - 40 && d.y > PANEL.top + 40 && d.y < vw.height - PANEL.bottom - 40)![0];
    const z0 = (await page.evaluate(() => window.mapTest.map()!.view()))!.zoom;
    await andRest(page, () => page.evaluate((i) => window.mapTest.map()!.focus(window.mapTest.pick([i])[0]!, true), id));
    expect((await page.evaluate(() => window.mapTest.map()!.view()))!.zoom).toBeCloseTo(z0, 3);
    const d = (await marks(page)).dots[id]!;
    expect(Math.abs(d.x - (PANEL.left + (vw.width - PANEL.right - PANEL.left) / 2))).toBeLessThan(3);
    expect(Math.abs(d.y - (PANEL.top + (vw.height - PANEL.bottom - PANEL.top) / 2))).toBeLessThan(3);
  });

  test('opening a building inside a number point: zooms in until it stands alone', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    const big = (await marks(page)).nums.sort((a, b) => b.ids.length - a.ids.length)[0]!;
    const z0 = (await page.evaluate(() => window.mapTest.map()!.view()))!.zoom;
    const id = big.ids[0]!;
    await andRest(page, () => page.evaluate((i) => window.mapTest.map()!.focus(window.mapTest.pick([i])[0]!, true), id));
    expect((await page.evaluate(() => window.mapTest.map()!.view()))!.zoom).toBeGreaterThan(z0);
    expect((await marks(page)).dots[id], 'stands alone').toBeTruthy();
  });

  test('a number point opened: its buildings split apart, no further than the view that holds them all', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    const num = (await marks(page)).nums.find((g) => g.ids.length >= 3 && g.ids.length <= 8)!;
    await andRest(page, () => page.evaluate((ids) => window.mapTest.map()!.split(window.mapTest.pick(ids)), num.ids));
    const m = await marks(page);
    const vw = page.viewportSize()!;
    for (const id of num.ids) {
      const at = m.dots[id] ?? m.nums.find((g) => g.ids.includes(id));
      expect(at, id).toBeTruthy();
      expect(at!.x).toBeGreaterThan(0);
      expect(at!.x).toBeLessThan(vw.width);
    }
    expect(m.nums.filter((g) => g.ids.some((i) => num.ids.includes(i))).length, 'it split').toBeLessThan(num.ids.length);
    // buildings in different places still merged: only because zooming further would lose some of them
    const place = (i: string) => { const b = BUILDINGS.find((x) => x.id === i)!; return `${b.lat.toFixed(4)},${b.lng.toFixed(4)}`; };
    const mixed = m.nums.filter((g) => g.ids.some((i) => num.ids.includes(i)) && new Set(g.ids.map(place)).size > 1);
    if (mixed.length) {
      const v = (await page.evaluate(() => window.mapTest.map()!.view()))!;
      await andRest(page, () => page.evaluate((x) => window.mapTest.map()!.moveTo(x), { ...v, zoom: v.zoom + 0.3 }));
      const closer = await marks(page);
      const seen = num.ids.filter((i) => { const p = closer.dots[i] ?? closer.nums.find((g) => g.ids.includes(i)); return p && p.x > 16 && p.x < vw.width - 16 && p.y > 16 && p.y < vw.height - 16; });
      // (16 px: the map keeps markers this far from the edge, R10)
      expect(seen.length, 'a closer view would lose some').toBeLessThan(num.ids.length);
    }
  });

  test('stop: a moving map stops where it is', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    await page.evaluate((ids) => window.mapTest.map()!.fitTo(window.mapTest.pick(ids)), SPREAD.slice(0, 2));
    await page.waitForTimeout(120);
    const at = await page.evaluate(() => (window.mapTest.map()!.stop(), window.mapTest.map()!.view()));
    await page.waitForTimeout(600);
    const later = await page.evaluate(() => window.mapTest.map()!.view());
    expect(later!.lng).toBeCloseTo(at!.lng, 6);
    expect(later!.zoom).toBeCloseTo(at!.zoom, 6);
  });

  test('back to a saved view (\uff1c)', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    await andRest(page, () => page.evaluate(() => window.mapTest.map()!.moveTo({ lng: 12.49, lat: 41.89, zoom: 9 })));
    const v = await page.evaluate(() => window.mapTest.map()!.view());
    expect([v!.lng, v!.lat, v!.zoom].map((x) => Number(x.toFixed(2)))).toEqual([12.49, 41.89, 9]);
  });
});

test.describe('markers (F5b)', () => {
  test('a dot opens its building; a number point reports its buildings; its number is its size', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    const m = await marks(page);
    const [id, d] = Object.entries(m.dots)[0]!;
    await page.mouse.click(d.x, d.y);
    const g = m.nums[0]!;
    expect(g.n).toBe(String(g.ids.length));
    await page.mouse.click(g.x, g.y);
    await expect.poll(() => page.evaluate(() => window.mapTest.events.filter((e) => /^(select|group):/.test(e)))).toEqual([`select:${id}`, `group:${g.ids.join('~')}`]);
  });

  test('keyboard: Tab reaches a marker, Enter opens it', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    const first = page.locator('svg.overlay .mk[role="button"]').first();
    await first.focus();
    await page.keyboard.press('Enter');
    const key = await first.getAttribute('data-key');
    expect(await page.evaluate(() => window.mapTest.events.filter((e) => /^(select|group):/.test(e)))).toEqual([key!.includes('~') ? `group:${key}` : `select:${key}`]);
  });

  test('ink ring: on while the mouse points, off when it leaves and when the map moves; never on by itself', async ({ mount, page, isMobile }) => {
    test.skip(isMobile, 'pointing with a mouse');
    await mount(<MapStory />);
    await mapReady(page);
    await expect(page.locator('svg.overlay .mk.hot')).toHaveCount(0);
    const [id, d] = Object.entries((await marks(page)).dots)[0]!;
    await page.mouse.move(d.x, d.y);
    await expect(page.locator(`svg.overlay circle.mk.dot[data-key="${id}"]`)).toHaveClass(/\bhot\b/);
    await page.mouse.move(5, 5);
    await expect(page.locator('svg.overlay .mk.hot')).toHaveCount(0);
    await page.mouse.move(d.x, d.y);
    await andRest(page, () => page.evaluate(() => window.mapTest.map()!.moveTo({ lng: 2, lat: 45, zoom: 5 })));
    await expect(page.locator(`svg.overlay circle.mk.dot[data-key="${id}"].hot`)).toHaveCount(0);
  });

  test('a finger tap leaves no ring', async ({ mount, page, isMobile }) => {
    test.skip(!isMobile, 'touch');
    await mount(<MapStory compact />);
    await mapReady(page);
    const [, d] = Object.entries((await marks(page)).dots)[0]!;
    await page.touchscreen.tap(d.x, d.y);
    await page.waitForTimeout(300);
    await expect(page.locator('svg.overlay .mk.hot')).toHaveCount(0);
  });

  test('a building pointed at in a list rings on the map; rows off screen dim their markers', async ({ mount, page }) => {
    await mount(<MapStory ids={SPREAD} searched />);
    await mapReady(page);
    await andRest(page, () => page.evaluate((ids) => window.mapTest.map()!.fitTo(window.mapTest.pick(ids)), SPREAD));
    await page.evaluate((ids) => window.mapTest.set({ hover: ids[0], seen: ids.slice(0, 2) }), SPREAD);
    await expect(page.locator(`circle.mk.dot[data-key="${SPREAD[0]}"]`)).toHaveClass(/\bhot\b/);
    for (const id of SPREAD.slice(2)) await expect(page.locator(`circle.mk.dot[data-key="${id}"]`)).toHaveClass(/\bdim\b/);
    for (const id of SPREAD.slice(0, 2)) await expect(page.locator(`circle.mk.dot[data-key="${id}"]`)).not.toHaveClass(/\bdim\b/);
  });

  test('names: with no search at a wide view, only exam buildings are named; a search names its results', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    const exam = new Set(BUILDINGS.filter((b) => b.exams.length > 0).map((b) => b.id));
    const named = (await marks(page)).names;
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((id) => !exam.has(id))).toEqual([]);
    await page.evaluate((ids) => window.mapTest.set({ ids, searched: true }), SPREAD);
    await andRest(page, () => page.evaluate((ids) => window.mapTest.map()!.fitTo(window.mapTest.pick(ids)), SPREAD));
    expect((await marks(page)).names.sort()).toEqual([...SPREAD].sort());
  });

  test('names stay off the scale bar, the source line and the zoom buttons', async ({ mount, page, isMobile }) => {
    await mount(<MapStory compact={isMobile} searched />);
    await mapReady(page);
    for (const v of [{ lng: 12.49, lat: 41.89, zoom: 12 }, { lng: 9.19, lat: 45.46, zoom: 11 }, { lng: 2.35, lat: 48.86, zoom: 11 }]) {
      await andRest(page, () => page.evaluate((x) => window.mapTest.map()!.moveTo(x), v));
      const hits = await page.evaluate(() => {
        const ui = [...document.querySelectorAll('.scale, .ctrls')].map((e) => e.getBoundingClientRect());
        const credit = document.querySelector('.credit')!;
        const range = document.createRange();
        range.selectNodeContents(credit);
        ui.push(range.getBoundingClientRect());
        const out: string[] = [];
        for (const t of document.querySelectorAll('svg.overlay .mk-label')) {
          const r = t.getBoundingClientRect();
          if (ui.some((u) => u.width && r.left < u.right && r.right > u.left && r.top < u.bottom && r.bottom > u.top)) out.push(t.textContent ?? '');
        }
        return out;
      });
      expect(hits, JSON.stringify(v)).toEqual([]);
    }
  });
});

test.describe('extras (F5d)', () => {
  test('+ and −: one step; with a card open, around its building', async ({ mount, page, isMobile }) => {
    test.skip(isMobile, 'phones zoom with two fingers');
    const PANEL = DESK;
    await mount(<MapStory padding={PANEL} />);
    await mapReady(page);
    const [id] = Object.entries((await marks(page)).dots).find(([, d]) => d.x > PANEL.left + 100)!;
    await page.evaluate((i) => window.mapTest.set({ selected: i }), id);
    const before = (await marks(page)).dots[id]!;
    const z0 = (await page.evaluate(() => window.mapTest.map()!.view()))!.zoom;
    await andRest(page, () => page.getByRole('button', { name: 'Zoom in' }).click());
    expect((await page.evaluate(() => window.mapTest.map()!.view()))!.zoom).toBeCloseTo(z0 + 1, 3);
    const after = await page.locator(`circle.mk.dot[data-key="${id}"], .sel-mark`).first().boundingBox();
    expect(Math.abs(after!.x + after!.width / 2 - before.x)).toBeLessThan(3);
    expect(Math.abs(after!.y + after!.height / 2 - before.y)).toBeLessThan(3);
    await andRest(page, () => page.getByRole('button', { name: 'Zoom out' }).click());
    expect((await page.evaluate(() => window.mapTest.map()!.view()))!.zoom).toBeCloseTo(z0, 3);
    await expectPressFeedback(page, page.getByRole('button', { name: 'Zoom in' }));
  });

  test('desktop: zoom buttons 16 px from the right, 24 px from the bottom; scale bar 16 px left of them on their bottom line (E1)', async ({ mount, page, isMobile }) => {
    test.skip(isMobile, 'desktop');
    await mount(<MapStory />);
    await mapReady(page);
    const vw = page.viewportSize()!;
    const z = (await page.locator('.ctrls').boundingBox())!;
    const s = (await page.locator('.scale').boundingBox())!;
    expect(Math.round(vw.width - (z.x + z.width))).toBe(16);
    expect(Math.round(vw.height - (z.y + z.height))).toBe(24);
    expect(Math.round(z.x - (s.x + s.width))).toBe(16);
    expect(Math.round(s.y + s.height)).toBe(Math.round(z.y + z.height));
  });

  test('phone: scale bar bottom left, the source line on the same bottom line, one line, inside the screen', async ({ mount, page, isMobile }) => {
    test.skip(!isMobile, 'phone');
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 700 });
      const c = await mount(<MapStory compact />);
      await mapReady(page);
      const s = (await page.locator('.scale').boundingBox())!;
      const range = await page.evaluate(() => {
        const r = document.createRange();
        r.selectNodeContents(document.querySelector('.credit')!);
        const b = r.getBoundingClientRect();
        return { left: b.left, right: b.right, bottom: b.bottom, height: b.height, rects: r.getClientRects().length };
      });
      expect(Math.abs(range.bottom - (s.y + s.height)), `width ${width}`).toBeLessThan(2);
      expect(range.rects, `one line at ${width}`).toBe(1);
      expect(range.left).toBeGreaterThan(s.x + s.width);
      expect(range.right).toBeLessThanOrEqual(width);
      await c.unmount();
    }
  });

  test('phone: with the keyboard leaving no room, the source line hides', async ({ mount, page, isMobile }) => {
    test.skip(!isMobile, 'phone');
    await page.setViewportSize({ width: 390, height: 110 });
    await mount(<MapStory compact />);
    await expect(page.locator('.credit')).toHaveClass(/\boff\b/);
    await page.setViewportSize({ width: 390, height: 700 });
    await expect(page.locator('.credit')).not.toHaveClass(/\boff\b/);
  });

  test('accessibility (map controls and markers)', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    await expectAccessible(page);
  });
});

test.describe('moving map (moved here from batch 4)', () => {
  test('camera time: a jump of 2 zoom levels takes 420 + 150 × 2 = 720 ms (±50 ms); reduced motion: at once', async ({ mount, page }) => {
    // real time: measured in the full run before going live (here); the deploy run checks the set length instead
    test.skip(!!process.env.CI, 'real time: before-going-live run only');
    await mount(<MapStory />);
    await mapReady(page);
    // the map ends its move on the first frame drawn after the 720 ms: in this test browser (software drawing, often
    // under load) one frame can take longer than the 50 ms allowed, so the longest frame gap seen is allowed on top
    const { took, frame } = await page.evaluate(async () => {
      const v = window.mapTest.map()!.view()!;
      const n = window.mapTest.events.length;
      let frame = 0, last = 0, on = true;
      const tick = (t: number) => { if (last) frame = Math.max(frame, t - last); last = t; if (on) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const t0 = performance.now();
      window.mapTest.map()!.moveTo({ ...v, zoom: v.zoom + 2 });
      while (!window.mapTest.events.slice(n).some((e) => e.startsWith('view:'))) await new Promise((r) => setTimeout(r, 5));
      on = false;
      return { took: performance.now() - t0, frame };
    });
    expect(took, 'not shorter than 720 ms').toBeGreaterThanOrEqual(720 - 50);
    expect(took, `not longer than 720 ms + 50 ms + one frame (${Math.round(frame)} ms)`).toBeLessThanOrEqual(720 + 50 + frame);
  });

  test('reduced motion: the camera jumps at once', async ({ mount, page }) => {
    await mount(<MapStory reduced />);
    await mapReady(page);
    const took = await page.evaluate(async () => {
      const v = window.mapTest.map()!.view()!;
      const n = window.mapTest.events.length;
      const t0 = performance.now();
      window.mapTest.map()!.moveTo({ ...v, zoom: v.zoom + 2 });
      while (!window.mapTest.events.slice(n).some((e) => e.startsWith('view:'))) await new Promise((r) => setTimeout(r, 5));
      return performance.now() - t0;
    });
    expect(took).toBeLessThan(60);
  });

  test('N13: a press while the map moves opens what was under the pointer when it went down', async ({ mount, page, isMobile }) => {
    // real time: measured in the full run before going live (here); the deploy run checks the set length instead
    test.skip(!!process.env.CI, 'real time: before-going-live run only');
    test.skip(isMobile, 'mouse press');
    await mount(<MapStory />);
    await mapReady(page);
    // a slow zoom about the middle: the dot nearest the middle moves little between reading it and pressing it
    await page.evaluate(() => {
      const v = window.mapTest.map()!.view()!;
      window.mapTest.map()!.moveTo({ ...v, zoom: v.zoom + 4 });
    });
    await page.waitForTimeout(250);
    // pressed and released as the browser does, in the page itself, so no time passes between finding the dot and
    // pressing it; the map keeps moving under the pointer for 250 ms before the release
    const { id, other } = await page.evaluate(async () => {
      const cx = innerWidth / 2, cy = innerHeight / 2;
      const dot = [...document.querySelectorAll('svg.overlay circle.mk.dot')].map((e) => ({ e, r: e.getBoundingClientRect() })).sort((a, b) => Math.hypot(a.r.x - cx, a.r.y - cy) - Math.hypot(b.r.x - cx, b.r.y - cy))[0]!;
      const x = dot.r.x + dot.r.width / 2, y = dot.r.y + dot.r.height / 2;
      const at = { clientX: x, clientY: y, bubbles: true, button: 0, pointerType: 'mouse', isPrimary: true, pointerId: 1 };
      dot.e.dispatchEvent(new PointerEvent('pointerdown', at));
      await new Promise((r) => setTimeout(r, 250));
      const now = document.elementFromPoint(x, y);
      window.dispatchEvent(new PointerEvent('pointerup', at));
      now?.dispatchEvent(new MouseEvent('click', { ...at, detail: 1 }));
      return { id: dot.e.getAttribute('data-key')!, other: now?.closest('svg.overlay .mk')?.getAttribute('data-key') ?? '' };
    });
    expect(other, 'the map moved on: the pointer is no longer on that dot').not.toBe(id);
    await expect.poll(() => page.evaluate(() => window.mapTest.events.filter((e) => /^(select|group):/.test(e)))).toEqual([`select:${id}`]);
  });

  test('B2: a finger between two close markers opens the nearer one', async ({ mount, page, isMobile }) => {
    test.skip(!isMobile, 'finger');
    await mount(<MapStory compact />);
    await mapReady(page);
    let pair: [string, { x: number; y: number }, string, { x: number; y: number }] | null = null;
    for (const v of [null, { lng: 11.3, lat: 44.5, zoom: 6.5 }, { lng: 12.4, lat: 41.9, zoom: 10 }, { lng: 2.3, lat: 48.85, zoom: 9 }]) {
      if (v) await andRest(page, () => page.evaluate((x) => window.mapTest.map()!.moveTo(x), v));
      const dots = Object.entries((await marks(page)).dots);
      for (let i = 0; i < dots.length && !pair; i++)
        for (let k = i + 1; k < dots.length && !pair; k++) {
          const [a, p] = dots[i]!, [b, q] = dots[k]!;
          const gap = Math.hypot(p.x - q.x, p.y - q.y);
          if (gap > 18 && gap < 34) pair = [a, p, b, q];
        }
      if (pair) break;
    }
    test.skip(!pair, 'no two markers close enough on these views');
    const [a, p, b, q] = pair!;
    await page.touchscreen.tap(p.x + (q.x - p.x) * 0.35, p.y + (q.y - p.y) * 0.35);
    await page.waitForTimeout(800);
    await page.touchscreen.tap(p.x + (q.x - p.x) * 0.65, p.y + (q.y - p.y) * 0.65);
    await expect.poll(() => page.evaluate(() => window.mapTest.events.filter((e) => e.startsWith('select:')))).toEqual([`select:${a}`, `select:${b}`]);
  });

  test('R6: + and the mouse wheel both regroup the number points during the zoom', async ({ mount, page, isMobile }) => {
    test.skip(isMobile, 'buttons and wheel');
    await mount(<MapStory />);
    await mapReady(page);
    const groups = () => page.evaluate(() => [...document.querySelectorAll('svg.overlay g.mk.num')].map((g) => g.getAttribute('data-key')!));
    /** Number points seen during a zoom (until the map stops) that were not there before it: new groupings */
    const regrouped = async (start: () => Promise<unknown>) => {
      const before = new Set(await groups());
      const n = await page.evaluate(() => window.mapTest.events.length);
      const fresh = new Set<string>();
      await start();
      for (let i = 0; i < 80; i++) {
        // read in one step: whether the zoom has ended, and the number points drawn while it had not
        const now = await page.evaluate((k) => window.mapTest.events.slice(k).some((e) => e.startsWith('view:')) ? null : [...document.querySelectorAll('svg.overlay g.mk.num')].map((g) => g.getAttribute('data-key')!), n);
        if (!now) break;
        for (const k of now) if (!before.has(k)) fresh.add(k);
        await page.waitForTimeout(15);
      }
      return fresh.size;
    };
    // every zoom regroups as it goes (user, 2026-12-01): + too
    await andRest(page, () => page.evaluate(() => window.mapTest.map()!.moveTo({ lng: 10, lat: 47, zoom: 4.2 })));
    expect(await regrouped(() => page.getByRole('button', { name: 'Zoom in' }).click()), 'the + zoom regroups as it goes').toBeGreaterThan(0);
    await andRest(page, () => page.evaluate(() => window.mapTest.map()!.moveTo({ lng: 10, lat: 47, zoom: 4.2 })));
    const wheelSteps = await regrouped(async () => {
      await page.mouse.move(700, 400);
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
    });
    expect(wheelSteps, 'the wheel regroups as it zooms').toBeGreaterThan(0);
  });
});

test.describe('basemap and number points (moved here from batch 4)', () => {
  /** Colour of the drawn map at a point of the page */
  const pixel = async (page: import('@playwright/test').Page, x: number, y: number) => {
    const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const [r, gg, bb] = g.getImageData(0, 0, 1, 1).data;
      return `#${[r, gg, bb].map((v) => v!.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    }, png);
  };
  // open sea west of Corsica (no land, no markers), at zoom 7
  const SEA = { lng: 7.6, lat: 41.9, zoom: 7 };

  for (const [tiles, colour, why] of [['slow', '#ECF1F8', 'no street tiles yet: the offline sea'], ['ok', '#D5DBE1', 'street tiles here: their water layer draws the sea, the offline layers step back']] as const)
    test(`zoom 7, ${why}`, async ({ mount, page }) => {
      await streetTiles(page, tiles);
      await mount(<MapStory start={SEA} />);
      await mapReady(page);
      await page.waitForTimeout(800);
      const vw = page.viewportSize()!;
      expect(await pixel(page, Math.round(vw.width / 2), Math.round(vw.height / 2))).toBe(colour);
    });

  test('number point ring: each category takes its share of the ring, in the category order', async ({ mount, page }) => {
    await mount(<MapStory />);
    await mapReady(page);
    const rings = await page.evaluate(() =>
      [...document.querySelectorAll('svg.overlay g.mk.num')].map((g) => {
        const ids = g.getAttribute('data-key')!.split('~');
        const parts = [...g.querySelectorAll('path')].map((p) => {
          const m = p.getAttribute('d')!.match(/M([-\d.]+),([-\d.]+) A[\d.]+,[\d.]+ 0 (\d) 1 ([-\d.]+),([-\d.]+)/)!;
          const a0 = Math.atan2(Number(m[2]), Number(m[1])), a1 = Math.atan2(Number(m[5]), Number(m[4]));
          let d = a1 - a0;
          if (d <= 0) d += Math.PI * 2;
          return { fill: p.getAttribute('fill')!, share: d / (Math.PI * 2) };
        });
        return { ids, parts, single: g.querySelectorAll('path').length === 0 };
      }),
    );
    expect(rings.length).toBeGreaterThan(5);
    for (const r of rings) {
      const counts = ERA_ORDER.map((e) => [ERAS[e].color, r.ids.filter((id) => BY_ID.get(id)!.era === e).length] as const).filter(([, n]) => n > 0);
      if (r.single) {
        expect(counts.length).toBe(1);
        continue;
      }
      expect(r.parts.map((p) => p.fill)).toEqual(counts.map(([c]) => c));
      for (let i = 0; i < counts.length; i++) expect(r.parts[i]!.share).toBeCloseTo(counts[i]![1] / r.ids.length, 2);
    }
  });
});
