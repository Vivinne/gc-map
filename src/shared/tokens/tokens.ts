
/**
 * Design tokens read from TypeScript: the colour of each style, the basemap colours and the spacing.
 * Kept from GC Atlas v1 (see KEEP.md). The page greys, motion, corners and sizes are in tokens.css.
 */
/** Colour of each style category ("Earth to sky": warm for the oldest styles, cool for the newest) */
export const ERA_COLORS = {
  ancient: '#D07863',
  medieval: '#BF8347',
  renaissance: '#A18F3A',
  mannerism: '#799C51',
  baroque: '#4B9C75',
  neoclassicism: '#1B9794',
  artnouveau: '#278CAB',
  modern: '#507CB5',
  beauxarts: '#6B8BA2',
  others: '#80878F',
} as const satisfies Record<string, string>;

/** Paper white (tokens.css --paper): panels, the open building's disc, the rims of number points */
export const PAPER = '#fff';

/** Motion times in ms, the same as --t-fast, --t-mid, --t-slow, --leave and --t-slide in tokens.css (a test keeps them equal) */
export const MOTION = { fast: 120, mid: 220, slow: 420, leave: 160, slide: 200 } as const;

/**
 * Sizes of the map's marks (px, radii). Drawn by the map's markers and read by its camera and its merging, so a
 * size changes in this one place (user, 2026-12-02).
 */
export const MARK = {
  /** a single building */
  dot: 7,
  /** a number point: small below 7 buildings, mid from 7, large from 15 */
  point: { small: 13.5, mid: 16, large: 19, midFrom: 7, largeFrom: 15 },
  /** the open building: its halo, the white disc and the disc's ink ring width */
  open: { halo: 18, disc: 13, ring: 3 },
} as const;

/** Basemap colours */
export const MAP_COLORS = {
  sea: '#ECF1F8',
  land: '#D5DBE1',
  road: '#F1F7FD',
  building: '#CBD1D7',
  border: '#FFFFFF',
} as const;

/** Spacing on the map: every floating part keeps this distance from the map and window edges */
export const INSET = 16;
/** Bottom line of the zoom buttons and the scale bar (desktop): clear of the map's source line under them (B6) */
export const MAP_BOTTOM = 24;
/** A phone page shorter than this (px, a keyboard up in landscape) has no room for the map's source line under the search box (R6) */
export const CREDIT_MIN_H = 120;
/** Desktop: width of the fixed rail on the left edge (tokens.css --rail-w) */
export const RAIL_W = 56;
/** Size of a zoom button (desktop, bottom right) */
export const ZOOM_BTN = 32;
/** Height of a control (buttons, search box) */
export const CONTROL_H = 32;
/** Height of a list row */
export const ROW_H = 40;
/** Phones and other touch screens: the smallest area a finger press reaches (Apple HIG 44 pt, WCAG 2.5.5 44 px; user, 2026-11-30) */
export const TOUCH_TARGET = 44;
