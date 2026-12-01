import type { Map as MlMap } from 'maplibre-gl';

/**
 * T9-1 (user, 2026-12-01): MapLibre 6.19 / 6.20 sends "abort tile" (AT) and "remove tile" (RMT) to its worker when a
 * street tile is cancelled, and keeps a wait for the worker's answer, which never comes: every card opened and closed
 * left about 36 waits (0.2 MB) for good. Nothing in MapLibre uses those answers, so the waits are dropped here:
 * the messages are still sent, and the caller gets its answer at once. Remove this file once MapLibre answers them
 * (e2e/memory.spec.ts then still passes without it).
 */
const NO_ANSWER_NEEDED = new Set(['AT', 'RMT', 'abortTile', 'removeTile']);

interface ActorLike {
  sendAsync(message: { type: string }, abort?: AbortController): Promise<unknown>;
  resolveRejects: Record<string, unknown>;
}

let patched = false;

export function dropUnansweredWaits(map: MlMap) {
  const reach = () => {
    if (patched) return;
    const actor = (map as unknown as { style?: { dispatcher?: { actors?: ActorLike[] } } }).style?.dispatcher?.actors?.[0];
    if (!actor) return;
    const proto = Object.getPrototypeOf(actor) as ActorLike;
    const send = proto.sendAsync;
    if (typeof send !== 'function' || !('resolveRejects' in actor)) return;
    patched = true;
    proto.sendAsync = function (this: ActorLike, message, abort) {
      if (!NO_ANSWER_NEEDED.has(message.type)) return send.call(this, message, abort);
      const before = new Set(Object.keys(this.resolveRejects));
      void send.call(this, message, abort).catch(() => {});
      for (const id of Object.keys(this.resolveRejects)) if (!before.has(id)) delete this.resolveRejects[id];
      return Promise.resolve();
    };
  };
  // the workers' actors appear a moment after the map starts: try again as data comes in, until they are reached
  const tryReach = () => {
    reach();
    if (patched) map.off('data', tryReach);
  };
  map.on('data', tryReach);
  tryReach();
}
