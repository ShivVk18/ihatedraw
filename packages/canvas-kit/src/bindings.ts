/**
 * Keeps connected elements together while the user edits the canvas:
 * - frame children (`frameId`) and bound texts (`containerId`) move with
 *   their container,
 * - arrows bound to two moving elements are translated,
 * - arrows bound to one moving element are re-routed as an orthogonal elbow
 *   from the binding's fixed point, and their bound label follows.
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";

type Pt = { x: number; y: number };
type Side = "left" | "right" | "top" | "bottom";

/** Grows a set of moving ids with everything that should travel along. */
export function expandMoveSet(elements: readonly CanvasElement[], ids: Iterable<string>): Set<string> {
  const set = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const el of elements) {
      if (el.isDeleted || set.has(el.id)) continue;
      const follows =
        (el.frameId && set.has(el.frameId)) ||
        (el.type === "text" && el.containerId && set.has(el.containerId)) ||
        (el.type === "arrow" &&
          el.startBinding &&
          el.endBinding &&
          set.has(el.startBinding.elementId) &&
          set.has(el.endBinding.elementId));
      if (follows) {
        set.add(el.id);
        changed = true;
      }
    }
  }
  return set;
}

function sideOf(fp: readonly [number, number]): Side {
  const [fx, fy] = fp;
  const d = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy };
  return (Object.keys(d) as Side[]).reduce((a, b) => (d[b] < d[a] ? b : a));
}

function anchor(el: CanvasElement, fp: readonly [number, number]): Pt {
  return { x: el.x + fp[0] * el.width, y: el.y + fp[1] * el.height };
}

/** Fixed point of the side centre facing `toward`, for bindings without one. */
function facingPoint(el: CanvasElement, toward: Pt): [number, number] {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (Math.abs(dx) * el.height >= Math.abs(dy) * el.width) return dx >= 0 ? [1, 0.5] : [0, 0.5];
  return dy >= 0 ? [0.5, 1] : [0.5, 0];
}

const horizontal = (s: Side) => s === "left" || s === "right";

/** Orthogonal route between two anchors leaving / entering the given sides. */
export function elbowRoute(s: Pt, sSide: Side, e: Pt, eSide: Side): Pt[] {
  if (horizontal(sSide) && horizontal(eSide)) {
    if (Math.abs(s.y - e.y) < 1) return [s, e];
    const mx = Math.round((s.x + e.x) / 2);
    return [s, { x: mx, y: s.y }, { x: mx, y: e.y }, e];
  }
  if (!horizontal(sSide) && !horizontal(eSide)) {
    if (Math.abs(s.x - e.x) < 1) return [s, e];
    const my = Math.round((s.y + e.y) / 2);
    return [s, { x: s.x, y: my }, { x: e.x, y: my }, e];
  }
  return horizontal(sSide) ? [s, { x: e.x, y: s.y }, e] : [s, { x: s.x, y: e.y }, e];
}

function longestSegmentMid(points: Pt[]): Pt {
  let best = points[0]!;
  let len = -1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const l = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (l > len) {
      len = l;
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return best;
}

const bump = (el: CanvasElement): CanvasElement => ({
  ...el,
  version: (el.version ?? 0) + 1,
  versionNonce: Math.floor(Math.random() * 2 ** 31),
  updated: Date.now(),
});

/**
 * Re-routes arrows that have exactly one bound end among `moved`. Arrows whose
 * both ends moved are expected to be in `moved` already (see expandMoveSet).
 */
export function rerouteBoundArrows(elements: CanvasElement[], moved: ReadonlySet<string>): CanvasElement[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const rerouted = new Map<string, CanvasElement>();

  for (const el of elements) {
    if (el.isDeleted || el.type !== "arrow" || moved.has(el.id)) continue;
    const sb = el.startBinding;
    const eb = el.endBinding;
    if (!sb && !eb) continue;
    if (!(sb && moved.has(sb.elementId)) && !(eb && moved.has(eb.elementId))) continue;

    const pts = (el.points ?? []).map(([px, py]) => ({ x: el.x + px, y: el.y + py }));
    if (pts.length < 2) continue;
    const startEl = sb ? byId.get(sb.elementId) : undefined;
    const endEl = eb ? byId.get(eb.elementId) : undefined;

    let s = pts[0]!;
    let e = pts[pts.length - 1]!;
    let sSide: Side = "right";
    let eSide: Side = "left";
    if (startEl && !startEl.isDeleted) {
      const fp = sb!.fixedPoint ?? facingPoint(startEl, endEl ? { x: endEl.x + endEl.width / 2, y: endEl.y + endEl.height / 2 } : e);
      s = anchor(startEl, fp);
      sSide = sideOf(fp);
    }
    if (endEl && !endEl.isDeleted) {
      const fp = eb!.fixedPoint ?? facingPoint(endEl, startEl ? { x: startEl.x + startEl.width / 2, y: startEl.y + startEl.height / 2 } : s);
      e = anchor(endEl, fp);
      eSide = sideOf(fp);
    }
    const route = elbowRoute(s, sSide, e, eSide).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
    const x0 = route[0]!.x;
    const y0 = route[0]!.y;
    const xs = route.map((p) => p.x);
    const ys = route.map((p) => p.y);
    rerouted.set(
      el.id,
      bump({
        ...el,
        x: x0,
        y: y0,
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        points: route.map((p) => [p.x - x0, p.y - y0] as const),
      }),
    );
  }
  if (rerouted.size === 0) return elements;

  return elements.map((el) => {
    const r = rerouted.get(el.id);
    if (r) return r;
    if (el.type === "text" && el.containerId && rerouted.has(el.containerId)) {
      const arrow = rerouted.get(el.containerId)!;
      const mid = longestSegmentMid((arrow.points ?? []).map(([px, py]) => ({ x: arrow.x + px, y: arrow.y + py })));
      return bump({ ...el, x: Math.round(mid.x - el.width / 2), y: Math.round(mid.y - el.height / 2) });
    }
    return el;
  });
}
