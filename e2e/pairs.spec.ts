/*
 * Layer 4.2, the follow-up steps (gc/test-plan.md 4.2, T7-1, user 2026-11-29): after every transition, \uff1c once and,
 * from the same start, Esc once. \uff1c must change the screen when it shows, Esc must close everything and leave the
 * map where it is; appendix D after each. Run before going live (npm run e2e:full).
 */
import { test } from '@playwright/test';
import { ACTIONS, DESKTOP_ONLY, PARK, RECIPES, act, expect, fresh, problems, record, screenOf, stateOf } from './support/site';

test.describe.configure({ timeout: 40 * 60 * 1000 });

for (const [state, recipe] of Object.entries(RECIPES))
  test(`after every step from ${state}: \uff1c, and Esc`, async ({ page, isMobile }, info) => {
    test.skip(isMobile && DESKTOP_ONLY.has(state), 'desktop panel folding');
    const reach = async () => {
      await fresh(page);
      for (const s of recipe) await act(page, isMobile, s);
    };
    await reach();
    const steps: string[] = [];
    for (const [n, a] of Object.entries(ACTIONS)) if (n !== 'back' && n !== 'esc' && (await a.can(page, isMobile))) steps.push(n);
    const bad: string[] = [];
    for (const n of steps)
      for (const then of ['back', 'esc'] as const) {
        await reach();
        if (!(await ACTIONS[n]!.can(page, isMobile))) continue;
        await act(page, isMobile, n);
        const mid = await screenOf(page);
        const before = await stateOf(page);
        if (then === 'back' && !(await ACTIONS.back!.can(page, isMobile))) {
          record({ project: info.project.name, test: `pairs ${state}`, step: `${n} > \uff1c`, to: 'no \uff1c here' });
          continue;
        }
        const m0 = new URL(page.url()).searchParams.get('m');
        await act(page, isMobile, then);
        if (!isMobile) await page.mouse.move(PARK.x, PARK.y);
        const s = await stateOf(page);
        const where = `${state} > ${n} (${mid}) > ${then === 'back' ? '\uff1c' : 'Esc'}`;
        for (const p of await problems(page, isMobile)) bad.push(`${where}: ${p}`);
        if (then === 'back' && s.address === before.address && s.history === before.history && s.panel === before.panel) bad.push(`${where}: \uff1c changed nothing`);
        if (then === 'esc') {
          if (s.address !== '') bad.push(`${where}: Esc left "${s.address}"`);
          if (s.panel && !/preview|search/.test(s.panel)) bad.push(`${where}: Esc left the panel "${s.panel}"`);
          if (new URL(page.url()).searchParams.get('m') !== m0) bad.push(`${where}: Esc moved the map`);
        }
        record({ project: info.project.name, test: `pairs ${state}`, step: `${n} > ${then}`, mid, to: await screenOf(page), ...s });
      }
    expect(bad).toEqual([]);
  });
