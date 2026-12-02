import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DOT_R, groupOnScreen, pointRadius } from '../geo';
import { ERAS, type Building } from '../../../data';
import type { ViewLike } from '../flatView';
import { labelSize } from './labelSize';
import { fill, labelLines } from './labelLines';
import NumberPoint from './NumberPoint';
import type { Padding } from '../camera/camera';
import { PAPER } from '../../../shared/tokens';

/* M8 markers and names: the SVG drawn over the map each frame (dots, number points, names, the open building's mark). */

/** Height of one line of the box a name keeps clear (12 px names; a larger system text makes it taller) */
const LABEL_BOX_H = 16;
/** Height of one line of the open building's name box */
const SEL_BOX_H = 20;
/** Text baseline below the middle of its box, as a share of the text's height */
const BASELINE = 0.25;
/** Halo of the open building's mark (the white disc with its ink ring is r 13) */
const SEL_HALO = 18;
/** Space kept between a map name and the map's controls */
const UI_GAP = 4;
/** A finger's touch circle around each single marker on phones */
const HIT_R = 20;

const size = (n: number) => (n > 1 ? pointRadius(n) : DOT_R);

/** Size of a name of one or two lines: the wider line, and every line as tall as the tallest */
function linesSize(lines: string[], open: boolean, host: Element, minLine: number) {
  const s = lines.map((t) => labelSize(t, open, host));
  const h = Math.max(...s.map((x) => x.h));
  const line = Math.max(minLine, h + (open ? 4 : 0));
  return { w: Math.max(...s.map((x) => x.w)), h, line, boxH: line * lines.length };
}

/** The name's text: one <tspan> per line, each line's baseline below the middle of its own line box */
function nameText(lines: string[], cls: string, x: number, top: number, line: number, h: number, anchor: 'start' | 'end' | 'middle') {
  return (
    <text className={cls} x={x} y={top + line / 2 + h * BASELINE} textAnchor={anchor}>
      {lines.map((t, i) => (
        <tspan key={i} x={x} y={top + line * i + line / 2 + h * BASELINE}>
          {t}
        </tspan>
      ))}
    </text>
  );
}

/**
 * Pointer handlers of one marker, number point or name (made by MapView: it keeps the hover and tap state).
 * With a `label` the mark is also a button for the keyboard and screen readers (Tab, Enter or Space); the
 * names and the phone touch circles repeat a marker, so they take no label and stay out of the Tab order.
 */
/** Where the pointer was pressed (none: the keyboard) */
export type Click = (at?: { clientX: number; clientY: number }) => void;
export type Act = (key: string, click: Click, label?: string) => {
  onPointerDown: (e: PointerEvent) => void;
  onPointerEnter: (e: PointerEvent) => void;
  onPointerLeave: () => void;
  onPointerMove: (e: PointerEvent) => void;
  'data-key': string;
  onClick: (e: MouseEvent) => void;
  tabIndex?: number;
  role?: string;
  'aria-label'?: string;
  'aria-hidden'?: boolean;
  onKeyDown?: (e: KeyboardEvent) => void;
  onFocus?: (e: FocusEvent) => void;
  onBlur?: () => void;
};

interface OverlayArgs {
  /** The map, or its stand-in while the map library loads (same projection) */
  map: ViewLike;
  /** The map's canvas container: the SVG is portalled into it */
  layer: HTMLElement;
  buildings: Building[];
  padding: Padding;
  selected: Building | null;
  /** Building(s) pointed at, in a list or on the map (ids joined by "~") */
  hot: string;
  seenIds: string[] | null;
  /** Whether a single marker gets its name */
  named: (b: Building) => boolean;
  compact: boolean;
  act: Act;
  onSelect(id: string): void;
  onGroup(ids: string[]): void;
  /** Number point groups kept through a zoom (see GroupKeep); absent: grouped afresh every time */
  keep?: GroupKeep;
}

/**
 * While the map zooms (a finger pinch, + / −, a camera move; not the mouse wheel, which regroups at every step,
 * 2026-11-25) the markers keep the grouping they had when the zoom
 * began and only follow the map (user, 2026-11-25: regrouping at every frame made the number points jump and change
 * their counts all through a zoom); the groups are made afresh once the zoom ends
 */
export interface GroupKeep {
  zooming: boolean;
  /** Ids of each group's buildings, from the last grouping made while the map was not zooming */
  last: string[][] | null;
  /** The map is moving (tests wait until it has stopped and the names are placed: data-names="placed") */
  moving?: boolean;
  /**
   * The names shown in the last frame: building id → side of its mark (1 right, −1 left). Names are placed afresh
   * every frame, so they never overlap; those already shown go first, on their own side, and new ones only fill the
   * room left, so a shown name is not pushed out by a newcomer (T11-1, user 2026-12-01: holding the names through a
   * move made them overlap and show late after a zoom)
   */
  names?: Map<string, 1 | -1> | null;
}

export function renderOverlay({ map, layer, buildings, padding, selected, hot, seenIds, named, compact, act, onSelect, onGroup, keep }: OverlayArgs): ReactNode {
  const hotSet = new Set(hot ? hot.split('~') : []);
  const seen = seenIds && seenIds.length ? new Set(seenIds) : null;
  const seenCls = (ids: string[]) => (seen && !ids.some((id) => seen.has(id)) ? ' dim' : '');
  const { clientWidth: W, clientHeight: H } = map.getContainer();
  // The world repeats sideways: each point is drawn on the copy nearest the middle of the free part of the map
  const mid = map.unproject([(padding.left + W - padding.right) / 2, H / 2]).lng;
  const proj = (lng: number, lat: number) => {
    const p = map.project([lng + 360 * Math.round((mid - lng) / 360), lat]);
    return { x: p.x, y: p.y };
  };
  const inView = (x: number, y: number, m = 40) => x > -m && y > -m && x < W + m && y < H + m;
  const marks: ReactNode[] = [];
  // Markers and number points a finger can mean: their centres and sizes on screen
  const targets: { x: number; y: number; r: number; go(): void }[] = [];
  const tapNearest = (e: { clientX: number; clientY: number } | undefined, own: string) => {
    if (!e) return onSelect(own);
    const box = layer.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    let best: (typeof targets)[number] | null = null, gap = Infinity;
    for (const t of targets) {
      const d = Math.hypot(t.x - x, t.y - y) - t.r;
      if (d < gap) (gap = d), (best = t);
    }
    if (best && gap <= HIT_R) best.go();
    else onSelect(own);
  };
  // Names beside every single marker (placed after all markers, see below)
  const labels: ReactNode[] = [];
  const singles: { b: Building; x: number; y: number }[] = [];
  // Screen boxes no name may cover: every marker and number point, then each name placed
  const taken: [number, number, number, number][] = [];
  const hits: ReactNode[] = [];
  const placed = buildings.map((b) => ({ item: b, ...proj(b.lng, b.lat) }));
  let groups: { items: Building[]; x: number; y: number }[] | null = null;
  if (keep?.zooming && keep.last) {
    // the same buildings as when the zoom began: each group sits at the mean of its buildings' places now
    const at = new Map(placed.map((p) => [p.item.id, p]));
    const kept = keep.last.map((ids) => ids.map((id) => at.get(id)));
    if (kept.every((g) => g.every(Boolean)) && kept.reduce((n, g) => n + g.length, 0) === placed.length) {
      groups = kept.map((g) => {
        const ps = g as (typeof placed)[number][];
        return { items: ps.map((p) => p.item), x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length };
      });
    }
  }
  if (!groups) {
    groups = groupOnScreen(placed, size);
    if (keep && !keep.zooming) keep.last = groups.map((g) => g.items.map((b) => b.id));
  }
  // The open building inside a number point: the point stays whole and is itself marked open (halo, ink
  // ring, the open building's name beside it); no separate mark is laid over it
  const selGroup = selected ? (groups.find((g) => g.items.length > 1 && g.items.some((b) => b.id === selected.id)) ?? null) : null;
  for (const g of groups) {
    if (!inView(g.x, g.y)) continue;
    if (g.items.length === 1) {
      const b = g.items[0]!;
      const on = selected?.id === b.id;
      targets.push({ x: g.x, y: g.y, r: DOT_R, go: () => onSelect(b.id) });
      marks.push(
        <circle key={b.id} className={`mk dot${hotSet.has(b.id) ? ' hot' : ''}${on ? ' sel' : ''}${seenCls([b.id])}`} cx={g.x} cy={g.y} r={DOT_R} fill={ERAS[b.era].color} {...act(b.id, () => onSelect(b.id), b.name)}>
          <title>{b.name}</title>
        </circle>,
      );
      // a finger's touch circle (r 20) can lie over a marker next to it: the tap goes to the marker nearest the finger
      if (compact) hits.push(<circle key={`h-${b.id}`} className="mk hit" cx={g.x} cy={g.y} r={HIT_R} {...act(b.id, (e) => tapNearest(e, b.id))} />);
      singles.push({ b, x: g.x, y: g.y });
      continue;
    }
    if (g === selGroup) continue;
    targets.push({ x: g.x, y: g.y, r: size(g.items.length), go: () => onGroup(g.items.map((b) => b.id)) });
    const gr = size(g.items.length) + 6;
    taken.push([g.x - gr, g.y - gr, g.x + gr, g.y + gr]);
    const key = g.items.map((b) => b.id).join('~');
    const isHot = hot === key || g.items.some((b) => hotSet.has(b.id));
    marks.push(
      <g key={key} className={`mk num${isHot ? ' hot' : ''}${seenCls(g.items.map((x) => x.id))}`} transform={`translate(${g.x.toFixed(1)},${g.y.toFixed(1)})`} {...act(key, () => onGroup(g.items.map((b) => b.id)), `${g.items.length} Architectures`)}>
        <NumberPoint group={g} />
        <title>{`${g.items.length} Architectures`}</title>
      </g>,
    );
  }
  for (const d of singles) taken.push([d.x - DOT_R - 1, d.y - DOT_R - 1, d.x + DOT_R + 1, d.y + DOT_R + 1]);
  // The map's own controls (scale bar, source line, zoom buttons): no name is drawn over them (N15)
  const box = map.getContainer().getBoundingClientRect();
  for (const el of layer.closest('.map-box')?.querySelectorAll('.scale, .credit, .ctrls') ?? []) {
    // the source line spans the phone width but its text sits right: only the text is kept clear
    let r = el.getBoundingClientRect();
    if (el.classList.contains('credit') && el.firstChild) {
      const range = document.createRange();
      range.selectNodeContents(el);
      r = range.getBoundingClientRect();
    }
    if (r.width) taken.push([r.left - box.left - UI_GAP, r.top - box.top - UI_GAP, r.right - box.left + UI_GAP, r.bottom - box.top + UI_GAP]);
  }
  // The open building inside a number point: that number point is not drawn; the open building's own mark
  // stands alone and the other buildings of that point are left out until the map is zoomed in again
  const sp = selected ? proj(selected.lng, selected.lat) : null;
  // The open building's name is placed first and always shows: right of its mark, else left, under, over, then
  // the four corners; when every place is taken it goes where it covers the least of other markers and names
  // (user, 2026-12-02), kept on the map. A long name takes two lines; only when the map is too narrow for the two
  // lines does the second end in …
  if (sp && inView(sp.x, sp.y)) {
    taken.push([sp.x - SEL_HALO, sp.y - SEL_HALO, sp.x + SEL_HALO, sp.y + SEL_HALO]);
    const gap = SEL_HALO + 3;
    let lines = labelLines(selected!.name);
    // measured as drawn (larger system text makes it wider and taller)
    let size = linesSize(lines, true, layer, SEL_BOX_H);
    const { x, y } = sp;
    const left = padding.left + 4, right = W - padding.right - 4;
    let placed: { box: [number, number, number, number]; tx: number; anchor: 'start' | 'end' | 'middle' } | null = null;
    /** How much of other markers and names a box covers (0: none) */
    const covered = (box: [number, number, number, number]) =>
      taken.reduce((a, t) => a + Math.max(0, Math.min(box[2], t[2]) - Math.max(box[0], t[0])) * Math.max(0, Math.min(box[3], t[3]) - Math.max(box[1], t[1])), 0);
    let least: { cover: number; box: [number, number, number, number]; tx: number; anchor: 'start' | 'end' | 'middle' } | null = null;
    // sides: [horizontal −1 left / 0 centred / 1 right, vertical −1 over / 0 level / 1 under]
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [1, 1], [-1, -1], [-1, 1]] as const;
    for (const [sx, sy] of sides) {
      const { w, boxH } = size;
      // a corner sits by the mark's halo, its near edge level with the mark's middle
      const reach = sy === 0 ? gap : sx === 0 ? 0 : gap * 0.6;
      const x0 = sx === 1 ? x + reach : sx === -1 ? x - reach - w : x - w / 2;
      const top = sy === 0 ? y - boxH / 2 : sx === 0 ? (sy === 1 ? y + SEL_HALO + 2 : y - SEL_HALO - 2 - boxH) : sy === 1 ? y + gap * 0.6 : y - gap * 0.6 - boxH;
      const box: [number, number, number, number] = [x0, top, x0 + w, top + boxH];
      if (box[0] < left || box[2] > right || box[1] < padding.top || box[3] > H - padding.bottom) continue;
      const spot = { box, tx: sx === 1 ? box[0] : sx === -1 ? box[2] : x, anchor: (sx === 1 ? 'start' : sx === -1 ? 'end' : 'middle') as 'start' | 'end' | 'middle' };
      const cover = covered(box);
      if (cover === 0) {
        placed = spot;
        break;
      }
      if (!least || cover < least.cover) least = { cover, ...spot };
    }
    if (!placed && least) placed = least;
    if (!placed) {
      const toRight = right - (x + gap) >= x - gap - left;
      const room = Math.max(0, toRight ? right - (x + gap) : x - gap - left);
      if (size.w > room) {
        // the characters that fit the room, at this name's own width per character
        const ch = size.w / Math.max(1, ...lines.map((t) => t.length));
        const most = Math.floor(room / ch);
        if (most > 2) {
          lines = fill(selected!.name, most);
          size = linesSize(lines, true, layer, SEL_BOX_H);
        }
      }
      const { w, boxH } = size;
      const x0 = toRight ? x + gap : x - gap - w;
      placed = { box: [x0, y - boxH / 2, x0 + w, y + boxH / 2], tx: toRight ? x0 : x0 + w, anchor: toRight ? 'start' : 'end' };
    }
    taken.push(placed.box);
    // no other name right beside the open mark, where it would read as the open building's name (user, 2026-12-02)
    taken.push([x - gap - 40, y - size.boxH / 2, x + gap + 40, y + size.boxH / 2]);
    labels.push(
      <g key="sel-label" className="mk name" {...act(selected!.id, () => onSelect(selected!.id))}>
        <rect className="name-hit" x={placed.box[0] - 2} y={placed.box[1]} width={placed.box[2] - placed.box[0] + 4} height={size.boxH} />
        {nameText(lines, 'mk-label sel', placed.tx, placed.box[1], size.line, size.h, placed.anchor)}
      </g>,
    );
  }
  // (the open building's name is placed above) then the rows on screen in the list, then the rest in list order
  const rank = (b: Building) => (seen?.has(b.id) ? 1 : 2);
  // names shown in the last frame go first, on their own side (T11-1)
  const before = keep?.names ?? null;
  const shown = new Map<string, 1 | -1>();
  const order = (b: Building) => (before?.has(b.id) ? 0 : 2) + rank(b);
  for (const { b, x, y } of [...singles].filter((d) => named(d.b) && d.b.id !== selected?.id).sort((p, q) => order(p.b) - order(q.b))) {
    const lines = labelLines(b.name);
    const { w, h, line, boxH } = linesSize(lines, false, layer, LABEL_BOX_H);
    const half = boxH / 2;
    // right of the dot, else left; a name (one or two lines) that would cover a marker or another name, run under a panel or leave the map is not drawn
    const gap = DOT_R + 4;
    const was = before?.get(b.id);
    for (const side of was === -1 ? ([-1, 1] as const) : ([1, -1] as const)) {
      const x0 = side === 1 ? x + gap : x - gap - w;
      const box: [number, number, number, number] = [x0, y - half, x0 + w, y + half];
      if (box[0] < padding.left + 4 || box[2] > W - padding.right - 4 || box[1] < padding.top || box[3] > H - padding.bottom || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      shown.set(b.id, side);
      // A name is part of its marker: pointing at it rings the dot, clicking it opens the card (both lines)
      labels.push(
        <g key={`l-${b.id}`} className={`mk name${hotSet.has(b.id) ? ' hot' : ''}${seen && !seen.has(b.id) ? ' dim' : ''}`} {...act(b.id, () => onSelect(b.id))}>
          <rect className="name-hit" x={box[0] - 2} y={box[1]} width={w + 4} height={boxH} />
          {nameText(lines, 'mk-label', side === 1 ? box[0] : box[2], box[1], line, h, side === 1 ? 'start' : 'end')}
        </g>,
      );
      break;
    }
  }
  if (keep) keep.names = shown;
  // The open building is always marked (when merged, its number point carries the mark, above)
  if (selected) {
    const { x, y } = proj(selected.lng, selected.lat);
    if (inView(x, y)) {
      marks.push(
        <g key="sel" className="sel-mark" transform={`translate(${x},${y})`}>
          <circle r={SEL_HALO} fill={ERAS[selected.era].color} opacity={0.22} />
          <circle r={13} fill={PAPER} style={{ stroke: 'var(--ink)' }} strokeWidth={3} />
          <circle r={DOT_R} fill={ERAS[selected.era].color} />
        </g>,
      );
    }
  }
  return createPortal(
    // data-names: tests wait for "placed" (names placed afresh after the map stopped) instead of a fixed time
    <svg className="overlay" width={W} height={H} data-names={keep?.moving ? 'held' : 'placed'}>
      {marks}
      {labels}
      {hits}
    </svg>,
    layer,
  );
}
