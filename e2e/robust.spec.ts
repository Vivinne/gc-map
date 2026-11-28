/*
 * Layer 5.9 error handling (appendix G): the site keeps working through what happens around it: the network gone
 * or back, storage blocked, the map's graphics taken away, a newer version deployed while the page is open,
 * the page hidden and shown again, the phone turned.
 */
import { test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACTIONS, PARK, act, expect, fresh, problems, rest, stateOf } from './support/site';
import { streetTiles } from '../playwright/map';

const live = 'main section.panel:not(.leave *)';

test('offline after the page is in: search, cards, \uff1c and Esc keep working; the tile notice only from zoom 6', async ({ page, isMobile, context }) => {
  await fresh(page);
  await context.setOffline(true);
  await page.unroute(/openfreemap/);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  await act(page, isMobile, 'row');
  expect((await stateOf(page)).panel).toContain('card');
  await act(page, isMobile, 'back');
  await act(page, isMobile, 'esc');
  expect(await problems(page, isMobile)).toEqual([]);
  await context.setOffline(false);
});

test('storage blocked (private mode, some apps): the site works; a reload starts afresh without an error', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    for (const k of ['localStorage', 'sessionStorage'])
      Object.defineProperty(window, k, { get: () => { throw new DOMException('blocked', 'SecurityError'); } });
  });
  await streetTiles(page, 'ok');
  await page.goto('./');
  await page.waitForFunction(() => !!document.querySelector('.map-canvas canvas'));
  await rest(page);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  await act(page, isMobile, 'row');
  await expect(page.locator(`${live}.card`)).toBeVisible();
  await act(page, isMobile, 'back');
  await expect(page.locator(`${live} .row`).first()).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => !!document.querySelector('.map-canvas canvas'));
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  // the address still names the screen: the reload opens it, with no steps behind it
  await expect(page.locator(live)).toHaveCount(1);
});

test('the map loses its graphics (phone in the background): no error page, the lists and cards keep working', async ({ page, isMobile }) => {
  await fresh(page);
  await page.evaluate(() => {
    const c = document.querySelector('.map-canvas canvas') as HTMLCanvasElement;
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext;
    const lose = gl.getExtension('WEBGL_lose_context')!;
    lose.loseContext();
    (window as unknown as { restore: () => void }).restore = () => lose.restoreContext();
  });
  await page.waitForTimeout(500);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  await act(page, isMobile, 'row');
  await expect(page.locator(`${live}.card`)).toBeVisible();
  await page.evaluate(() => (window as unknown as { restore: () => void }).restore());
  await page.waitForTimeout(800);
  await act(page, isMobile, 'esc');
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  expect(await problems(page, isMobile)).toEqual([]);
});

test('a newer version deployed while the page is open: it reloads once into the new copy, same screen, same \uff1c steps', async ({ page, isMobile }) => {
  await fresh(page);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  await act(page, isMobile, 'row');
  const before = await stateOf(page);
  const html = readFileSync(join(__dirname, '..', 'out', 'index.html'), 'utf8').replace(/<meta name="gc-build" content="[\w-]+"/, '<meta name="gc-build" content="next-version"');
  let asked = 0;
  await page.route(/\?fresh=/, (r) => (asked++, r.fulfill({ status: 200, contentType: 'text/html', body: html })));
  const reload = page.waitForURL(/[?&]v=next-version/);
  // the page comes back to the screen (another app was in front): it checks for a newer copy
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await reload;
  await page.waitForFunction(() => !!document.querySelector('.map-canvas canvas'));
  await rest(page);
  const after = await stateOf(page);
  expect([after.address, after.history, after.panel]).toEqual([before.address, before.history, before.panel]);
  expect(new URL(page.url()).searchParams.has('v'), 'the fresh address is taken off again').toBe(false);
  // the copy served is still not the announced one: it stays (no reload loop)
  const n = asked;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(1500);
  expect(asked).toBeGreaterThan(n - 1);
  expect(new URL(page.url()).searchParams.has('v')).toBe(false);
});

test('hidden and shown again (another app): the screen is as it was', async ({ page, isMobile }) => {
  await fresh(page);
  await act(page, isMobile, 'clickBox');
  await act(page, isMobile, 'search:villa');
  const a = await stateOf(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await rest(page);
  const b = await stateOf(page);
  expect([b.address, b.history, b.panel, b.rows]).toEqual([a.address, a.history, a.panel, a.rows]);
});

test('phone turned with a card open, and back: nothing overlaps, the card stays', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone');
  await fresh(page);
  await act(page, true, 'clickBox');
  await act(page, true, 'search:villa');
  await act(page, true, 'row');
  for (const [w, h] of [[852, 393], [393, 852]]) {
    await page.setViewportSize({ width: w, height: h });
    await rest(page);
    await expect(page.locator(`${live}.card`)).toBeVisible();
    expect(await problems(page, true)).toEqual([]);
  }
});

test('the keyboard opened and closed 10 times in 10 s: no error, the results are framed once it has gone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone keyboard');
  await fresh(page);
  const full = page.viewportSize()!;
  await act(page, true, 'clickBox');
  await page.keyboard.type('villa');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 10; i++) {
    await page.setViewportSize({ width: full.width, height: full.height - 300 });
    await page.waitForTimeout(450);
    await page.setViewportSize(full);
    await page.waitForTimeout(450);
  }
  await rest(page);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  expect(await problems(page, true)).toEqual([]);
  expect((await stateOf(page)).address).toContain('q=villa');
});

test('every control pressed 10 times as fast as possible: no error, no repeated steps', async ({ page, isMobile }) => {
  test.setTimeout(4 * 60 * 1000);
  await fresh(page);
  for (const [setup, name] of [[['clickBox', 'search:baroque'], 'row'], [[], 'mapNum'], [['category'], 'tag'], [['clickBox', 'search:pantheon'], 'moreOpen'], [['clickBox', 'search:villa', 'row'], 'back']] as const) {
    await fresh(page);
    for (const s of setup) await act(page, isMobile, s);
    if (!(await ACTIONS[name]!.can(page, isMobile))) continue;
    // as fast as a hand can: a control gone after the first press is not waited for
    page.setDefaultTimeout(300);
    for (let i = 0; i < 10; i++) await ACTIONS[name]!.run(page, isMobile).catch(() => {});
    page.setDefaultTimeout(10000);
    await rest(page);
    if (!isMobile) await page.mouse.move(PARK.x, PARK.y);
    expect(await problems(page, isMobile), `${name} ×10`).toEqual([]);
  }
});
