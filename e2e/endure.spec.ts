/*
 * Layer 5.8 endurance: 10 minutes of steady mixed use on a desktop, a Galaxy A and an iPhone in LINE. Every minute the
 * page's memory, its number of elements and its saved data are read: none may keep growing.
 * ENDURE_MIN: minutes (default 10).
 */
import { test } from '@playwright/test';
import { ACTIONS, PARK, act, expect, fresh, problems, record } from './support/site';

const MINUTES = Number(process.env.ENDURE_MIN ?? 10);

for (const [name, size] of [['desktop', null], ['Galaxy A', [360, 740]], ['iPhone in LINE', [393, 752]]] as const)
  test(`${MINUTES} minutes: ${name}`, async ({ page, isMobile, context }, info) => {
    test.skip((name === 'desktop') === isMobile, 'other device');
    test.setTimeout((MINUTES + 5) * 60 * 1000);
    if (size) await page.setViewportSize({ width: size[0], height: size[1] });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    await fresh(page);
    const read = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      const m = (await cdp.send('Performance.getMetrics')).metrics;
      const v = (k: string) => m.find((x) => x.name === k)?.value ?? 0;
      const dom = await page.evaluate(() => ({ elements: document.getElementsByTagName('*').length, saved: JSON.stringify({ ...localStorage }).length + JSON.stringify({ ...sessionStorage }).length }));
      return { heapMB: Math.round(v('JSHeapUsedSize') / 1e5) / 10, nodes: v('Nodes'), listeners: v('JSEventListeners'), ...dom };
    };
    await act(page, isMobile, 'esc');
    const samples = [await read()];
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const names = Object.keys(ACTIONS).filter((n) => n !== 'reload');
    const end = Date.now() + MINUTES * 60 * 1000;
    let next = Date.now() + 60 * 1000;
    const bad: string[] = [];
    while (Date.now() < end) {
      const can: string[] = [];
      for (const n of names) if (await ACTIONS[n]!.can(page, isMobile)) can.push(n);
      await act(page, isMobile, can[Math.floor(rand() * can.length)]!).catch(() => {});
      if (Date.now() >= next) {
        next += 60 * 1000;
        if (!isMobile) await page.mouse.move(PARK.x, PARK.y);
        for (const p of await problems(page, isMobile)) bad.push(`minute ${samples.length}: ${p}`);
        // measured on the plain map each time, so the counts compare like with like
        await act(page, isMobile, 'esc');
        samples.push(await read());
      }
    }
    record({ project: info.project.name, test: `endure ${name}`, step: 'samples', samples });
    info.annotations.push({ type: 'samples', description: JSON.stringify(samples) });
    expect(bad).toEqual([]);
    // no steady growth: the last minutes are not above the early ones by more than half (after the first minute's warm-up)
    const early = samples.slice(1, 4), late = samples.slice(-3);
    const most = (s: typeof samples, k: 'heapMB' | 'nodes' | 'listeners' | 'saved') => Math.max(...s.map((x) => x[k]));
    // (the number of elements follows what the map shows where it was left, so it is recorded, not judged)
    for (const k of ['heapMB', 'listeners', 'saved'] as const) expect(most(late, k), `${k}: ${samples.map((s) => s[k]).join(' ')}`).toBeLessThanOrEqual(most(early, k) * 1.5 + 1);
    // memory per minute after the warm-up (MB); compared with the old site in the report
    info.annotations.push({ type: 'heap MB a minute', description: ((samples.at(-1)!.heapMB - samples[1]!.heapMB) / (samples.length - 2)).toFixed(2) });
  });
