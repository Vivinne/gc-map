import { MARK } from '../../shared/tokens';

export type Bounds = [[number, number], [number, number]];

export function boundsOf(list: { lng: number; lat: number }[]): Bounds | null {
  if (!list.length) return null;
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of list) {
    w = Math.min(w, p.lng); e = Math.max(e, p.lng);
    s = Math.min(s, p.lat); n = Math.max(n, p.lat);
  }
  return [[w, s], [e, n]];
}

/**
 * Middle of a box as the map draws it: halfway across, and halfway up on the (Mercator) map, which lies
 * north of the middle latitude. Framing on the middle latitude put the northern buildings of a spread
 * search (Finland with France and Italy) under the search box on short maps (N21).
 */
export function boundsCenter(b: Bounds): [number, number] {
  const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const mid = (y(b[0][1]) + y(b[1][1])) / 2;
  return [(b[0][0] + b[1][0]) / 2, (360 / Math.PI) * Math.atan(Math.exp(mid)) - 90];
}

export interface Pad {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * The map's free part for framing, kept at least `min` px each way (2026-11-23 fix 4): on a very short or narrow map the
 * panels and margins could take more than the whole map, and the camera then got no valid place to go.
 * The margin `frame` shrinks first; if that is not enough, the parts the panels cover shrink in proportion.
 * Returns the panel padding (`p`) and the padding with the margin added (`f`).
 */
export function roomFor(W: number, H: number, pad: Pad, frame: number, min: number): { p: Pad; f: Pad } {
  const axis = (size: number, a: number, b: number): [number, number, number] => {
    const free = size - a - b;
    if (free - 2 * frame >= min) return [a, b, frame];
    if (free >= min) return [a, b, Math.max(0, (free - min) / 2)];
    const keep = Math.max(0, size - min) / Math.max(1, a + b);
    return [a * keep, b * keep, 0];
  };
  const [top, bottom, fy] = axis(H, pad.top, pad.bottom);
  const [left, right, fx] = axis(W, pad.left, pad.right);
  return { p: { top, right, bottom, left }, f: { top: top + fy, right: right + fx, bottom: bottom + fy, left: left + fx } };
}

/** Radius of a number point by its count (sizes: tokens MARK) */
export function pointRadius(n: number): number {
  const p = MARK.point;
  return n >= p.largeFrom ? p.large : n >= p.midFrom ? p.mid : p.small;
}

/** Marker radius of a single building (tokens MARK) */
export const DOT_R = MARK.dot;

export interface Placed<T> {
  item: T;
  x: number;
  y: number;
}

export interface Group<T> {
  items: T[];
  x: number;
  y: number;
}

/**
 * Markers that would overlap on screen merge into one group, until no two groups overlap.
 * Works on screen positions only, so a pan keeps the same groups and a zoom regroups them.
 * `size(n, items)` is the radius drawn for a group of n (the items let one marker be drawn larger, e.g. the open building).
 */
export function groupOnScreen<T>(points: Placed<T>[], size: (n: number, items: T[]) => number, gap: number = MARK.gap): Group<T>[] {
  let groups: Group<T>[] = points.map((p) => ({ items: [p.item], x: p.x, y: p.y }));
  for (let pass = 0; pass < 20; pass++) {
    let merged = false;
    const out: Group<T>[] = [];
    for (const g of groups) {
      const hit = out.find((o) => Math.hypot(o.x - g.x, o.y - g.y) < size(o.items.length, o.items) + size(g.items.length, g.items) + gap);
      if (!hit) {
        out.push({ ...g, items: [...g.items] });
        continue;
      }
      const n = hit.items.length + g.items.length;
      hit.x = (hit.x * hit.items.length + g.x * g.items.length) / n;
      hit.y = (hit.y * hit.items.length + g.y * g.items.length) / n;
      hit.items.push(...g.items);
      merged = true;
    }
    groups = out;
    if (!merged) break;
  }
  return groups;
}
