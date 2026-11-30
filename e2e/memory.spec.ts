/*
 * T9-1 (2026-12-01): memory left behind by use. Opening a card and going back (the map zooms to street level and
 * out) leaves about 36 promises waiting for ever, about 0.2 MB a round: inside MapLibre (6.19, 6.20), the worker never
 * answers the abortTile / removeTile messages sent when a street tile is cancelled, so their waits stay in the
 * main thread's Actor (resolveRejects). Reported upstream; expected to fail until MapLibre fixes it, then this turns
 * red and the expectation is removed. Full run only (not the deploy run).
 */
import { expect, test, type Page } from '@playwright/test';
import { act, fresh } from './support/site';

async function promises(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const proto = await cdp.send('Runtime.evaluate', { expression: 'Promise.prototype' });
  const all = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto.result.objectId! });
  const n = await cdp.send('Runtime.callFunctionOn', { objectId: all.objects.objectId!, functionDeclaration: 'function () { return this.length; }', returnByValue: true });
  await cdp.detach();
  return n.result.value as number;
}

test('memory: 20 rounds of card and ＜ leave nothing waiting (T9-1, MapLibre, not fixed yet)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'one device is enough');
  test.fail(true, 'T9-1: MapLibre leaves cancelled street tile messages unanswered');
  test.setTimeout(300_000);
  await fresh(page);
  await act(page, false, 'clickBox');
  await act(page, false, 'search:villa');
  const before = await promises(page);
  for (let i = 0; i < 20; i++) {
    await act(page, false, 'row');
    await act(page, false, 'back');
  }
  expect(await promises(page) - before).toBeLessThanOrEqual(20);
});
