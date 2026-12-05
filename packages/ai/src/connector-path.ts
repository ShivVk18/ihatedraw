export interface Point2D {
  x: number;
  y: number;
}

export interface ConnectorSegment {
  from: Point2D;
  to: Point2D;
  kind: "horizontal" | "vertical" | "diagonal";
  length: number;
  startDist: number;
  endDist: number;
}

export interface ConnectorConstructionPath {
  sourcePoint: Point2D;
  targetPoint: Point2D;
  points: Point2D[];
  segments: ConnectorSegment[];
  totalLength: number;
  endArrowhead: "arrow" | null;
  progress: number;
}

export interface SampledConnectorFrame {
  tip: Point2D;
  partialPoints: Point2D[];
  relativePoints: Array<[number, number]>;
  width: number;
  height: number;
  showArrowhead: boolean;
}

export function buildConnectorConstructionPath(
  points: readonly Point2D[],
  endArrowhead: "arrow" | null = "arrow",
): ConnectorConstructionPath {
  const clean: Point2D[] =
    points.length >= 2
      ? points.map((p) => ({ x: p.x, y: p.y }))
      : [
          { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0 },
          { x: (points[0]?.x ?? 0) + 1, y: points[0]?.y ?? 0 },
        ];

  const segments: ConnectorSegment[] = [];
  let totalLength = 0;

  for (let i = 1; i < clean.length; i++) {
    const from = clean[i - 1]!;
    const to = clean[i]!;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const kind: ConnectorSegment["kind"] =
      Math.abs(dy) < 1.5 ? "horizontal" : Math.abs(dx) < 1.5 ? "vertical" : "diagonal";

    segments.push({
      from,
      to,
      kind,
      length,
      startDist: totalLength,
      endDist: totalLength + length,
    });
    totalLength += length;
  }

  return {
    sourcePoint: clean[0]!,
    targetPoint: clean[clean.length - 1]!,
    points: clean,
    segments,
    totalLength,
    endArrowhead,
    progress: 0,
  };
}

/**
 * Single source of truth for both connector rendering and AI cursor position.
 * Guarantees `tip` is identical to the last point of `partialPoints`.
 */
export function sampleConnectorAtProgress(
  path: ConnectorConstructionPath,
  progress01: number,
): SampledConnectorFrame {
  const p = Math.max(0, Math.min(1, progress01));
  const origin = path.sourcePoint;

  if (p <= 0 || path.totalLength <= 0) {
    const tip = { ...origin };
    return {
      tip,
      partialPoints: [tip, { x: tip.x + 1, y: tip.y }],
      relativePoints: [
        [0, 0],
        [1, 0],
      ],
      width: 1,
      height: 1,
      showArrowhead: false,
    };
  }

  if (p >= 1) {
    const partialPoints = path.points.map((pt) => ({ ...pt }));
    return buildFrameResult(origin, path.targetPoint, partialPoints, true);
  }

  const targetDist = path.totalLength * p;
  const partialPoints: Point2D[] = [{ ...origin }];
  let tip: Point2D = { ...origin };

  for (const seg of path.segments) {
    if (targetDist >= seg.endDist) {
      partialPoints.push({ ...seg.to });
      tip = { ...seg.to };
    } else {
      const t = seg.length > 0 ? Math.max(0, Math.min(1, (targetDist - seg.startDist) / seg.length)) : 1;
      tip = {
        x: seg.from.x + (seg.to.x - seg.from.x) * t,
        y: seg.from.y + (seg.to.y - seg.from.y) * t,
      };
      partialPoints.push(tip);
      break;
    }
  }

  return buildFrameResult(origin, tip, partialPoints, false);
}

function buildFrameResult(
  origin: Point2D,
  tip: Point2D,
  partialPoints: Point2D[],
  showArrowhead: boolean,
): SampledConnectorFrame {
  const relativePoints: Array<[number, number]> = partialPoints.map((pt) => [
    Math.round(pt.x - origin.x),
    Math.round(pt.y - origin.y),
  ]);
  let minRx = 0;
  let minRy = 0;
  let maxRx = 0;
  let maxRy = 0;
  for (const [rx, ry] of relativePoints) {
    minRx = Math.min(minRx, rx);
    minRy = Math.min(minRy, ry);
    maxRx = Math.max(maxRx, rx);
    maxRy = Math.max(maxRy, ry);
  }
  return {
    tip,
    partialPoints,
    relativePoints,
    width: Math.max(1, maxRx - minRx),
    height: Math.max(1, maxRy - minRy),
    showArrowhead,
  };
}
