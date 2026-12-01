/* M camera: the length and path of a camera move, checked without a clock (the deploy run; real time is measured before going live). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { camMs, glide, MAP_MS } from './camera';

/** A stand-in for the map: records which move was asked for and how */
function fake(zoom: number) {
  const calls: { kind: string; duration: number; zoom: number }[] = [];
  const map = {
    getZoom: () => zoom,
    easeTo: (o: { duration: number; zoom: number }) => calls.push({ kind: 'ease', duration: o.duration, zoom: o.zoom }),
    flyTo: (o: { duration: number; zoom: number }) => calls.push({ kind: 'fly', duration: o.duration, zoom: o.zoom }),
  };
  return { map: map as never, calls };
}

test('camera: a jump of 2 zoom levels takes 420 + 150 × 2 = 720 ms; the longest takes 1600 ms', () => {
  assert.equal(MAP_MS, 420);
  assert.equal(camMs(2), 720);
  assert.equal(camMs(-2), 720);
  assert.equal(camMs(20), 1600);
});

test('camera: a long move (1.5 levels or more, in or out) takes the fly path with the same length; short moves ease (T11-3)', () => {
  const ease = (t: number) => t;
  const long = fake(10);
  glide(long.map, { center: [12, 42], zoom: 8, duration: camMs(2), easing: ease });
  assert.deepEqual(long.calls, [{ kind: 'fly', duration: 720, zoom: 8 }]);
  const zoomIn = fake(8);
  glide(zoomIn.map, { center: [12, 42], zoom: 10, duration: camMs(2), easing: ease });
  assert.deepEqual(zoomIn.calls, [{ kind: 'fly', duration: 720, zoom: 10 }]);
  const short = fake(8);
  glide(short.map, { center: [12, 42], zoom: 9, duration: camMs(1), easing: ease });
  assert.deepEqual(short.calls, [{ kind: 'ease', duration: 570, zoom: 9 }]);
  // reduced motion: no fly, at once
  const still = fake(8);
  glide(still.map, { center: [12, 42], zoom: 12, duration: 0, easing: ease });
  assert.deepEqual(still.calls, [{ kind: 'ease', duration: 0, zoom: 12 }]);
});
