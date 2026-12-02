import { useRef } from 'react';
import type { Building } from '../../../data';
import type { GroupKeep } from './overlay';

/*
 * F5b markers: which buildings carry a name, and the marks' memory from one frame to the next. The map only reports
 * its scale and when it moves, zooms and stops; the rules for what the marks show stay here (user, 2026-12-02).
 */

/** With no search, every name shows when the scale bar reads this length (metres) or less; wider, only exam buildings */
const NAME_SCALE = 100000;

/**
 * Which buildings carry a name (SPEC R6): every one while a search is on or from 100 km down on the scale bar; otherwise
 * only buildings set in past TEST-ARCHED papers and the open building
 */
export function nameRule(searched: boolean, scaleMetres: number | null, openId: string | undefined): (b: Building) => boolean {
  const all = searched || (scaleMetres != null && scaleMetres <= NAME_SCALE);
  return (b) => all || b.exams.length > 0 || b.id === openId;
}

/** The marks' memory between frames (groups kept through a zoom, names shown, whether the map moves), owned here */
export function useMarkMemory() {
  const keep = useRef<GroupKeep>({ zooming: false, last: null, moving: false, names: null });
  return {
    keep: keep.current,
    /** the map started to move: the overlay tells tests it has not settled */
    moving: () => {
      keep.current.moving = true;
    },
    /** the map has stopped */
    stopped: () => {
      keep.current.moving = false;
    },
    /** a zoom has ended */
    zoomEnded: () => {
      keep.current.zooming = false;
    },
  };
}
