/* The loading screen draws the phone search box as the shell does (src/entry/Boot.tsx). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('boot: the phone hint and the phone width are the shell\'s own', () => {
  const boot = readFileSync('src/entry/Boot.tsx', 'utf8');
  const box = readFileSync('src/features/search/SearchBox.tsx', 'utf8');
  const hint = (s: string, name: string) => s.match(new RegExp(`${name} = '([^']+)'`))?.[1];
  assert.equal(hint(boot, 'BOOT_HINT'), hint(box, 'PHONE_HINT'));
  const media = readFileSync('src/shared/device/media.ts', 'utf8').match(/MOBILE_QUERY = '\(max-width: (\d+)px\)'/)?.[1];
  const css = readFileSync('src/entry/entry.css', 'utf8').match(/@media \(max-width: ([\d.]+)em\)/)?.[1];
  assert.equal(Number(css) * 16, Number(media));
});
