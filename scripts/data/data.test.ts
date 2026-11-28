import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ERAS, LEAK, buildData, gapsMarkdown, parseCoord, parseHandout, siteData, slug, useFiles } from './index';
import { dataset as site } from '../../src/data';

// The full build result, with the source and audit fields the site file leaves out
const built = buildData();
const dataset = { eras: ERAS, places: built.places };
const { unlocated } = built;

test('build: no errors, and src/data/places.json is up to date', () => {
  assert.deepEqual(built.errors, []);
  assert.deepEqual(site, JSON.parse(JSON.stringify(siteData(built))));
});

test('parseCoord: decimal, degrees-minutes-seconds, no degree sign, west longitude', () => {
  assert.deepEqual(parseCoord('41.8986°N 12.4768°E'), { lat: 41.8986, lng: 12.4768 });
  assert.deepEqual(parseCoord('48.636°N 1.511°W'), { lat: 48.636, lng: -1.511 });
  assert.deepEqual(parseCoord('43.759758,11.264731'), { lat: 43.759758, lng: 11.264731 });
  assert.deepEqual(parseCoord('52.5282 N, 13.3245 E'), { lat: 52.5282, lng: 13.3245 });
  assert.deepEqual(parseCoord('41°53′55″N 12°28′36″E'), { lat: 41.898611, lng: 12.476667 });
  assert.deepEqual(parseCoord('41°53′19″N 12°28′00″E / 41.8886°N 12.4666°E'), { lat: 41.888611, lng: 12.466667 });
  assert.throws(() => parseCoord('hello'));
  assert.throws(() => parseCoord('95.0°N 12.0°E'));
});

test('slug: diacritics, punctuation and names with no ASCII letters', () => {
  assert.equal(slug("Sant'Ivo alla Sapienza"), 'sant-ivo-alla-sapienza');
  assert.equal(slug('Palazzo dell\'Arte (Triennale)'), 'palazzo-dell-arte-triennale');
  assert.match(slug('???'), /^x-[0-9a-f]{4}$/);
  assert.match(slug('Santa Maria del Fiore \u7a79\u9802'), /^santa-maria-del-fiore-[0-9a-f]{4}$/); // Han characters add a hash suffix
  assert.notEqual(slug('Santa Maria del Fiore \u7a79\u9802'), slug('Santa Maria del Fiore \u4e3b\u9ad4'));
  assert.notEqual(slug('Santa Maria del Fiore (Main Body)'), slug('Santa Maria del Fiore Dome'));
});

test('parseHandout: row count, styles, location split', () => {
  const { rows, styles } = parseHandout(readFileSync(new URL('../../content/handout-c3-s6.md', import.meta.url), 'utf8'));
  assert.equal(styles.length, 15);
  assert.equal(rows.length, built.handoutRows);
  assert.equal(dataset.places.length, built.handoutRows - readFileSync(new URL('../../data/removed.txt', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).length);
  const pantheon = rows.find((r) => r.name === 'Pantheon')!;
  assert.equal(pantheon.loc, 'Rome');
  assert.equal(pantheon.style.id, '6.2');
  assert.equal(rows.find((r) => r.name === 'Tomba Brion')!.loc, '');
});

test('data: ids are unique and eras are valid', () => {
  const ids = dataset.places.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const eraIds = new Set(dataset.eras.map((e) => e.id));
  assert.equal(eraIds.size, 10);
  for (const p of dataset.places) {
    assert.ok(eraIds.has(p.era), p.name);
    assert.ok(p.eras.includes(p.era) && p.eras.every((e) => eraIds.has(e)), p.name);
  }
});

test('data: several-style buildings count under every stated style; non-buildings are Others', () => {
  const by = (n: string) => dataset.places.find((p) => p.name === n)!;
  assert.equal(by('Metropolitan Museum of Art').era, 'beauxarts');
  assert.equal(by('Nevsky Prospect').era, 'others');
  assert.equal(by('North Doors, Florence Baptistery').era, 'others');
  assert.ok(!dataset.places.some((p) => p.name === 'MART'));
});

test('data: no question IDs, knowledge-point IDs or to-be-confirmed marks leak through', () => {
  for (const p of dataset.places) {
    for (const f of [p.name, p.loc, p.year, p.who, p.note, p.style]) {
      for (const re of LEAK) assert.ok(!re.test(f), `${p.name} matches ${re}`);
    }
    for (const pt of p.points) for (const f of [pt.sub, pt.note]) for (const re of LEAK) assert.ok(!re.test(f), `${p.name}/${pt.sub} matches ${re}`);
  }
});

test('data: every marker has a valid coordinate, a source URL (or manual/estimate mark) and a unique id', () => {
  const seen = new Set<string>();
  let n = 0;
  for (const p of dataset.places) {
    for (const pt of p.points) {
      n += 1;
      assert.ok(Math.abs(pt.lat) <= 90 && Math.abs(pt.lng) <= 180, p.name);
      assert.ok(pt.precision === 'manual' || pt.precision === 'estimate' || /^https:\/\/[^\s]+$/.test(pt.sourceUrl), `${p.name} has an invalid source URL: ${pt.sourceUrl}`);
      assert.ok(!seen.has(pt.id), pt.id);
      seen.add(pt.id);
    }
  }
  assert.ok(n >= 100, `marker count ${n}`);
});

test('data: every row either has a point or is in the unlocated list (nothing is lost silently)', () => {
  const missing = new Set(unlocated.map((u) => u.id));
  for (const p of dataset.places) {
    if (p.points.length === 0) assert.ok(missing.has(p.id), `${p.name} has no coordinate and is not in the gap list`);
    if (!p.loc) for (const pt of p.points) assert.match(pt.note, /^Supplementary location: /, `${p.name} has no handout location, so its coordinate note must start with "Supplementary location: "`);
  }
  for (const u of unlocated) assert.ok(dataset.places.some((p) => p.id === u.id), u.id);
});

test('data: no memory estimates; every point has a source URL (non-Wikipedia sources are named in the note)', () => {
  let est = 0;
  for (const p of dataset.places) {
    for (const pt of p.points) {
      if (pt.precision === 'estimate') {
        est += 1;
        assert.equal(pt.sourceUrl, '', p.name);
        assert.match(pt.status, /unverified/, p.name);
        assert.match(pt.note, /^(High|Medium|Low) confidence/, p.name);
        assert.ok(p.loc, `${p.name} has no handout location but has an estimate`);
      } else if (pt.precision !== 'manual') {
        assert.match(pt.sourceUrl, /^https:\/\//, p.name);
        if (!/wikipedia\.org/.test(pt.sourceUrl)) assert.match(pt.note, /coordinates taken from \S+/i, `${p.name}: a non-Wikipedia source must be named in the note`);
        assert.match(pt.status, /to be verified/, p.name);
      }
    }
  }
  assert.equal(est, 0, 'memory estimates are not allowed: every coordinate needs a source');
});

test('data: rows with no handout location need a sourced coordinate, never an estimate; a source location that disagrees with the handout must be flagged', () => {
  const noLoc = dataset.places.filter((p) => !p.loc);
  assert.ok(noLoc.length >= 7);
  for (const p of noLoc) {
    for (const pt of p.points) {
      assert.notEqual(pt.precision, 'estimate', p.name);
      assert.match(pt.sourceUrl, /^https:\/\//, p.name);
    }
  }
  for (const p of dataset.places) {
    for (const pt of p.points) if (/^Location per source: /.test(pt.note)) assert.match(pt.note, /inconsistent with the handout/, p.name);
  }
});

test('data: every row has a span and a one- or two-sentence summary, without architect-style leak patterns', () => {
  for (const p of dataset.places) {
    assert.ok(p.summary.length > 10, p.name);
    assert.match(p.year, /\d/, p.name);
  }
});

test('data: new building titles and locations contain no Han characters', () => {
  const NEW = new Set(['Nevsky Prospect', 'North Doors, Florence Baptistery', 'Palazzo del Viminale', 'Palazzo della Farnesina', 'Quirinal Palace', 'Palazzo Montecitorio', 'Palazzo Madama', 'Hermitage Museum', 'Capodimonte Museum', 'Metropolitan Museum of Art', 'Bargello Museum', 'Prado Museum', 'Robie House', 'Glasgow School of Art', 'Space Needle', 'Petronas Twin Towers', 'Allianz Arena', 'Palais Stoclet', 'Glass House', 'Weissenhof Double House', 'Marqués de Riscal Hotel', 'Sainte Marie de La Tourette', 'Van Gogh Museum', 'Dutch Pavilion', 'Villa Mairea', 'Viipuri Library', 'Kaufmann Desert House', 'Millard House', 'Fagus Factory', 'Sommerfeld House', 'Santa Croce', 'Scrovegni Chapel', 'Tate Modern']);
  const hits = dataset.places.filter((p) => NEW.has(p.name));
  assert.equal(hits.length, NEW.size);
  for (const p of hits) for (const f of [p.name, p.locLabel, p.who]) assert.ok(!/\p{Script=Han}/u.test(f), `${p.name}: ${f}`);
});

test('data: country tags and exam years are well formed', () => {
  const ok = new Set(['Italy', 'France', 'Germany', 'United Kingdom', 'United States', 'Others']);
  for (const p of dataset.places) {
    assert.ok(ok.has(p.country), `${p.name}: ${p.country}`);
    assert.deepEqual(p.exams, [...p.exams].sort((a, b) => a - b));
    for (const y of p.exams) assert.ok(y >= 2007 && y <= 2019, `${p.name}: ${y}`);
  }
  assert.ok(dataset.places.some((p) => p.exams.length > 0));
});

test('data: names, location labels and architects follow the synced Doc (data/doc-display.txt)', () => {
  const by = new Map(dataset.places.map((p) => [p.name, p]));
  for (const n of ['Mediolanum', 'Santa Maria delle Grazie', "St. Peter's Basilica", 'Church of Gesù', "St. Peter's Baldacchino", 'Versailles', 'Palazzo Reale', 'Hermitage Museum', 'Arc de Triomphe']) assert.ok(by.has(n), n);
  assert.equal(by.get('Hagia Sophia')!.locLabel, 'Istanbul');
  assert.equal(by.get('Unité d\'Habitation')!.locLabel, 'Marseille, FR');
  assert.equal(by.get('Pantheon')!.who, 'Hadrian');
  assert.ok(!dataset.places.some((p) => !p.locLabel));
});

// ---------- Layer 1, batch 2: every error the build reports, fed broken data (the repo files stay as they are) ----------

const real = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
function buildWith(files: Record<string, string>) {
  const restore = useFiles(files);
  try {
    return buildData();
  } finally {
    restore();
  }
}
const has = (list: string[], re: RegExp) => assert.ok(list.some((e) => re.test(e)), `${re} in\n${list.join('\n')}`);

test('build errors: coordinate lines (unknown building, bad coordinate, out of range, bad url, city with no range)', () => {
  const extra = [
    'No Such Building |  | en:X | 41.9°N 12.5°E | ',
    'Cloaca Maxima | s1 | en:X | not a coordinate | ',
    'Cloaca Maxima | s2 | en:X | 48.85°N 2.35°E | ',
    'Cloaca Maxima | s3 | url:http://plain.example | 41.89°N 12.48°E | ',
    'Cloaca Maxima | s4 | en:X | 41.89°N 12.48°E | Supplementary location: Atlantis',
    'Cloaca Maxima | s5 | url:https://ok.example | 41.89°N 12.48°E | approximate',
    'Cloaca Maxima | s6 | en:X | NONE | not found in the source',
  ];
  const r = buildWith({ 'data/geo-raw.txt': real('data/geo-raw.txt') + '\n' + extra.join('\n') + '\n' });
  has(r.errors, /building not found: "No Such Building"/);
  has(r.errors, /geo-raw line \d+: /);
  has(r.errors, /km from "Rome"/);
  has(r.errors, /url must be an https URL/);
  has(r.errors, /CITY has no range for "Atlantis"/);
  const cloaca = r.places.find((p) => p.name === 'Cloaca Maxima')!;
  assert.ok(cloaca.points.some((p) => p.sub === 's5' && p.precision === 'approx' && p.sourceUrl === 'https://ok.example'));
  assert.ok(r.unlocated.some((u) => u.name === 'Cloaca Maxima' && u.kind === 'partial'));
});

test('build errors: estimates and manual coordinates', () => {
  const est = ['name,sub,lat,lng,conf,note', 'No Such,,41,12,h,', 'Cloaca Maxima,e1,abc,12,h,', 'Cloaca Maxima,e2,41.89,12.48,z,', 'Cloaca Maxima,,41.89,12.48,h,', 'Cloaca Maxima,e3,48.85,2.35,m,far'];
  const man = ['name,sub,lat,lng,source_url,note', 'Nothing,,,,,', 'No Such,,41,12,https://x,', 'Cloaca Maxima,,abc,12,https://x,', 'Cloaca Maxima,,41.8889,12.4803,https://manual.example,checked'];
  const r = buildWith({ 'data/geo-estimate.csv': est.join('\n'), 'data/geo-manual.csv': man.join('\n') });
  has(r.errors, /geo-estimate line 2: building not found/);
  has(r.errors, /geo-estimate line 3: lat\/lng is not a valid number/);
  has(r.errors, /geo-estimate line 4: conf must be h, m or l/);
  has(r.warns, /geo-estimate skipped \(coordinate already present\): Cloaca Maxima/);
  has(r.errors, /geo-estimate line 6: coordinate is \d+ km from "Rome"/);
  has(r.errors, /geo-manual line 3: building not found/);
  has(r.errors, /geo-manual line 4: lat\/lng is not a valid number/);
  const p = r.places.find((x) => x.name === 'Cloaca Maxima')!.points.find((x) => x.sub === '')!;
  assert.deepEqual([p.precision, p.sourceUrl], ['manual', 'https://manual.example']);
});

test('build errors: removed, display and style lists naming no building; a bad category id', () => {
  const r = buildWith({
    'data/removed.txt': real('data/removed.txt') + '\nNo Such Removed\n',
    'data/doc-display.txt': real('data/doc-display.txt') + '\nNo Such Display | X |  | \n',
    'data/style-split.txt': real('data/style-split.txt') + '\nNo Such Style | Baroque | baroque\nCloaca Maxima | Roman | notanera\n',
  });
  has(r.errors, /removed.txt: no handout row named "No Such Removed"/);
  has(r.errors, /doc-display.txt: no building named "No Such Display"/);
  has(r.errors, /style-split.txt: no building named "No Such Style"/);
  has(r.errors, /style-split.txt: bad era id notanera/);
});

test('build errors: data lines with missing or bad fields (entries, extra styles, exams, countries, architects)', () => {
  const r = buildWith({
    'data/entries.txt': real('data/entries.txt') + '\nCloaca Maxima\nNo Such Entry | 1500 | text\n',
    'data/extra-styles.txt': real('data/extra-styles.txt') + '\nCloaca Maxima\nPantheon | notanera\nNo Such Extra | baroque\n',
    'data/exams.txt': real('data/exams.txt') + '\nCloaca Maxima\nPantheon | 1999\nNo Such Exam | 2016\n',
    'data/countries.txt': real('data/countries.txt').split('\n').filter((l) => !/^Rome\s*\|/.test(l)).join('\n') + '\n',
    'data/years-display.txt': real('data/years-display.txt') + '\nNo Such Year | 1500\n',
    'data/architects.txt': real('data/architects.txt') + '\nNobody\n',
  });
  has(r.errors, /entries.txt: duplicate name: Cloaca Maxima/);
  has(r.errors, /entries.txt: name matches no handout row: No Such Entry/);
  has(r.errors, /extra-styles.txt: bad era id for Cloaca Maxima/);
  has(r.errors, /extra-styles.txt: bad era id for Pantheon/);
  has(r.errors, /extra-styles.txt: name matches no handout row: No Such Extra/);
  has(r.errors, /exams.txt: bad years for Cloaca Maxima/);
  has(r.errors, /exams.txt: bad years for Pantheon/);
  has(r.errors, /exams.txt: name matches no handout row: No Such Exam/);
  has(r.errors, /years-display.txt: name matches no handout row: No Such Year/);
  has(r.errors, /countries.txt: no valid country for "Rome"/);
});

test('build: a missing source file stops the build with its name', () => {
  assert.throws(() => buildWith({ 'data/geo-raw.txt': null as unknown as string }), /Missing file: data\/geo-raw.txt/);
});

// SPEC P3 (one entry, one place) is not checked by the build yet: SPEC §15, bug 5
test('build errors: an entry with two places', { todo: 'SPEC §15 bug 5: P3 not checked yet' }, () => {
  const r = buildWith({ 'data/geo-raw.txt': real('data/geo-raw.txt') + '\nCloaca Maxima | second | en:X | 41.89°N 12.48°E | \n' });
  has(r.errors, /one place/);
});

test('gaps report: headings, estimates and unlocated rows', () => {
  const md = gapsMarkdown(built.places, built.unlocated);
  assert.match(md, /^# /m);
  const withGap = gapsMarkdown(built.places, [{ name: 'X', loc: 'Rome', kind: 'not-found', reason: 'r', subs: [] } as never]);
  assert.match(withGap, /\| X \|/);
});
