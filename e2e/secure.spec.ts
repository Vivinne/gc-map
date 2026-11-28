/*
 * Layer 5.10 security, privacy, licences and 5.11 before going live: an address cannot run code on the page;
 * the page talks only to itself and the street tile server; it keeps only the recent lists and the steps behind \uff1c;
 * the map's sources are named; the built site has its licence notices, no test pages, a 404 page and the old
 * /atlas address moving on.
 */
import { test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act, expect, fresh, rest } from './support/site';
import { streetTiles } from '../playwright/map';

const OUT = join(__dirname, '..', 'out');

for (const [name, query] of [
  ['a script in the search', `q=${encodeURIComponent('<img src=x onerror="window.__hit=1">')}`],
  ['a script as a building', `b=${encodeURIComponent('<script>window.__hit=1</script>')}`],
  ['a script in a number point', `g=${encodeURIComponent('"><svg onload=window.__hit=1>')}`],
  ['a link to code as the map view', 'm=javascript:window.__hit=1'],
] as const)
  test(`an address cannot run code: ${name}`, async ({ page }) => {
    let dialog = false;
    page.on('dialog', (d) => ((dialog = true), d.dismiss()));
    await streetTiles(page, 'ok');
    await page.goto(`./?${query}`);
    await page.waitForFunction(() => !!document.querySelector('.map-canvas canvas'));
    await rest(page);
    expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
    expect(dialog).toBe(false);
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
  });

test('the page talks only to itself and the street tile server; it keeps only its own lists', async ({ page, isMobile }) => {
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await fresh(page);
  for (const s of ['clickBox', 'search:villa', 'row', 'back', 'category', 'tag', 'esc']) await act(page, isMobile, s);
  expect([...hosts].filter((h) => !/^localhost(:\d+)?$/.test(h) && h !== 'tiles.openfreemap.org')).toEqual([]);
  const keys = await page.evaluate(() => [...Object.keys(localStorage).map((k) => `local ${k}`), ...Object.keys(sessionStorage).map((k) => `session ${k}`)].sort());
  const allowed = /^(local gc-atlas:recent-(text|building)|session gc-map:(history|draft|folded|sheet)|session gc-atlas:(fresh|reloaded)|session seeded)$/;
  expect(keys.filter((k) => !allowed.test(k))).toEqual([]);
  // the page's own rules allow nothing else either
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')).toMatch(/connect-src 'self' https:\/\/tiles\.openfreemap\.org;/);
});

test('the map names its sources on every screen', async ({ page, isMobile }) => {
  await fresh(page);
  for (const s of ['clickBox', 'search:villa', 'row', 'esc', 'category']) {
    await act(page, isMobile, s);
    await expect(page.locator('.credit')).toHaveText('Natural Earth, OpenFreeMap, OpenMapTiles, OpenStreetMap contributors');
  }
});

test('the built site: licence notices, no test pages, a robots file, no source maps of tests', async () => {
  const files: string[] = [];
  const walk = (d: string) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : files.push(relative(OUT, join(d, f)))));
  walk(OUT);
  const notices = readFileSync(join(OUT, 'licenses.txt'), 'utf8');
  expect(notices).toMatch(/OpenStreetMap contributors/);
  expect(notices).toMatch(/Natural Earth/);
  expect(notices.length).toBeGreaterThan(2000);
  expect(files.filter((f) => /\.(ct|story|spec|test)\.|playwright|e2e\//.test(f))).toEqual([]);
  expect(existsSync(join(OUT, 'robots.txt'))).toBe(true);
  const js = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(OUT, f), 'utf8')).join('\n');
  expect(js).not.toMatch(/mapTest|layoutTest|historyTest/);
});

test('an unknown address shows the 404 page with a way back', async ({ page }) => {
  const r = await page.goto('./no-such-page');
  expect(r?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to the map' })).toBeVisible();
});

test('the old /atlas address moves on to the map with its search', async ({ page }) => {
  await streetTiles(page, 'ok');
  await page.goto('./atlas/?q=villa');
  await page.waitForURL((u) => !u.pathname.includes('atlas'));
  expect(new URL(page.url()).searchParams.get('q')).toBe('villa');
});
