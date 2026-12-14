import { memo } from "react";
import type { BinaryFiles, CanvasElement } from "@sketchdoc/core/canvas-types";
import { canvasColors, canvasTheme } from "@sketchdoc/ui/tokens";
import {
  buildSmoothFreehandPath,
  fontStackForFamily,
  polygonPointsForShape,
  stickyPath,
  strokeDashArrayForStyle,
} from "./vector-renderer";
import { textLines } from "./container-text";

/*
 * Elements are never mutated: an edit replaces the object. So each one is
 * memoised on identity, and a drag redraws only the elements it moves.
 */

function renderCanvasArrowhead(
  tip: readonly [number, number],
  prev: readonly [number, number],
  kind: CanvasElement["endArrowhead"],
  color: string,
  sw: number,
  key: string,
) {
  if (!kind) return null;
  const angle = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  const size = Math.max(8, sw * 3.5 + 4);
  if (kind === "dot") {
    return (
      <circle
        key={key}
        cx={tip[0]}
        cy={tip[1]}
        r={Math.max(3, sw * 1.6)}
        fill={color}
      />
    );
  }
  if (kind === "bar") {
    const x1 = tip[0] + size * 0.45 * Math.cos(angle + Math.PI / 2);
    const y1 = tip[1] + size * 0.45 * Math.sin(angle + Math.PI / 2);
    const x2 = tip[0] + size * 0.45 * Math.cos(angle - Math.PI / 2);
    const y2 = tip[1] + size * 0.45 * Math.sin(angle - Math.PI / 2);
    return (
      <line
        key={key}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={sw}
        strokeLinecap="round"
      />
    );
  }
  const spread = Math.PI / 6.5;
  const x1 = tip[0] - size * Math.cos(angle - spread);
  const y1 = tip[1] - size * Math.sin(angle - spread);
  const x2 = tip[0] - size * Math.cos(angle + spread);
  const y2 = tip[1] - size * Math.sin(angle + spread);
  if (kind === "triangle") {
    return (
      <polygon
        key={key}
        points={`${tip[0]},${tip[1]} ${x1},${y1} ${x2},${y2}`}
        fill={color}
      />
    );
  }
  return (
    <polyline
      key={key}
      points={`${x1},${y1} ${tip[0]},${tip[1]} ${x2},${y2}`}
      fill="none"
      stroke={color}
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

const GlassDefs = memo(function GlassDefs({ el }: { el: CanvasElement }) {
  const base =
    el.backgroundColor && el.backgroundColor !== "transparent"
      ? el.backgroundColor
      : canvasColors.glassStroke;
  return (
    <g>
      <linearGradient id={`glass-fill-${el.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={canvasColors.white} stopOpacity="0.45" />
        <stop offset="45%" stopColor={base} stopOpacity="0.24" />
        <stop offset="100%" stopColor={base} stopOpacity="0.08" />
      </linearGradient>
      <linearGradient id={`glass-stroke-${el.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={canvasColors.white} stopOpacity="0.95" />
        <stop offset="50%" stopColor={el.strokeColor || base} stopOpacity="0.6" />
        <stop offset="100%" stopColor={canvasColors.white} stopOpacity="0.75" />
      </linearGradient>
    </g>
  );
});

const FillPattern = memo(function FillPattern({ el }: { el: CanvasElement }) {
  return (
    <pattern
      id={`fill-pat-${el.id}`}
      width={10}
      height={10}
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <line
        x1={0}
        y1={0}
        x2={0}
        y2={10}
        stroke={el.backgroundColor}
        strokeWidth={2}
        strokeOpacity={0.75}
      />
      {el.fillStyle === "cross-hatch" && (
        <line
          x1={0}
          y1={0}
          x2={10}
          y2={0}
          stroke={el.backgroundColor}
          strokeWidth={2}
          strokeOpacity={0.75}
        />
      )}
    </pattern>
  );
});

interface ElementViewProps {
  el: CanvasElement;
  /** Its text is in the inline editor, so it is not drawn here. */
  editing: boolean;
  /** Plays the entrance animation for agent-made elements. */
  agentIn: boolean;
  imageUrl?: string;
}

const ElementView = memo(function ElementView({ el, editing, agentIn, imageUrl }: ElementViewProps) {
  const opacity = Math.max(0, Math.min(1, (el.opacity ?? 100) / 100));
  const hasBg = el.backgroundColor !== "transparent" && Boolean(el.backgroundColor);
  const isGlass = el.fillStyle === "glass";
  const fill = isGlass
    ? `url(#glass-fill-${el.id})`
    : !hasBg
      ? "none"
      : el.fillStyle === "hachure" || el.fillStyle === "cross-hatch"
        ? `url(#fill-pat-${el.id})`
        : el.backgroundColor;
  const stroke = isGlass ? `url(#glass-stroke-${el.id})` : el.strokeColor || canvasColors.ink;
  const sw = el.strokeWidth || 2;
  const dash = strokeDashArrayForStyle(el.strokeStyle, sw);
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const rot = el.angle
    ? `rotate(${(el.angle * 180) / Math.PI} ${cx} ${cy})`
    : undefined;

  return (
    <g opacity={opacity} transform={rot} filter={isGlass ? "url(#glass-shadow)" : undefined} className={agentIn ? "ihd-agent-in" : undefined}>
      {el.type === "rectangle" && (
        <rect
          x={el.x}
          y={el.y}
          width={el.width}
          height={el.height}
          rx={el.roundness ? Math.min(16, Math.min(el.width, el.height) / 4) : 0}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      )}
      {el.type === "squircle" && (
        <rect
          x={el.x}
          y={el.y}
          width={el.width}
          height={el.height}
          rx={Math.min(32, Math.min(el.width, el.height) * 0.28)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      )}
      {el.type === "pill" && (
        <rect
          x={el.x}
          y={el.y}
          width={el.width}
          height={el.height}
          rx={Math.min(el.width, el.height) / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      )}
      {el.type === "sticky" && (
        <path
          d={stickyPath(el.x, el.y, el.width, el.height)}
          fill={fill === "none" ? canvasColors.stickyFill : fill}
          stroke={stroke || canvasColors.stickyStroke}
          strokeWidth={Math.min(sw, 1.5)}
          strokeLinejoin="round"
        />
      )}
      {el.type === "frame" && (
        <>
          <rect
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            rx={8}
            fill="none"
            stroke={stroke}
            strokeWidth={1.25}
            strokeDasharray="6 4"
          />
          <text
            x={el.x + 8}
            y={el.y - 6}
            fontFamily={fontStackForFamily(3)}
            fontSize={11}
            fontWeight={500}
            fill={stroke}
          >
            {el.name ?? "Frame"}
          </text>
        </>
      )}
      {el.type === "ellipse" && (
        <ellipse
          cx={cx}
          cy={cy}
          rx={Math.max(1, el.width / 2)}
          ry={Math.max(1, el.height / 2)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      )}
      {(el.type === "diamond" ||
        el.type === "triangle" ||
        el.type === "hexagon" ||
        el.type === "star") && (
        <polygon
          points={polygonPointsForShape(el)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeLinejoin="round"
          strokeDasharray={dash}
        />
      )}
      {el.type === "freedraw" && el.points && el.points.length > 0 && (
        <path
          d={buildSmoothFreehandPath(
            el.points.map(([px, py]) => [el.x + px, el.y + py] as const),
          )}
          fill="none"
          stroke={stroke}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {(el.type === "line" || el.type === "arrow") &&
        el.points &&
        el.points.length >= 2 &&
        (() => {
          const isCurved = !el.elbowed && el.roundness?.type === 2 && el.points.length === 2;
          const p0 = el.points[0]!;
          const pLast = el.points[el.points.length - 1]!;
          const x0 = el.x + p0[0];
          const y0 = el.y + p0[1];
          const x1 = el.x + pLast[0];
          const y1 = el.y + pLast[1];
          const dx = x1 - x0;
          const dy = y1 - y0;
          const horiz = Math.abs(dx) >= Math.abs(dy);
          const c1x = horiz ? x0 + dx / 2 : x0;
          const c1y = horiz ? y0 : y0 + dy / 2;
          const c2x = horiz ? x0 + dx / 2 : x1;
          const c2y = horiz ? y1 : y0 + dy / 2;
          const startRef: readonly [number, number] = isCurved
            ? [c1x, c1y]
            : [el.x + el.points[1]![0], el.y + el.points[1]![1]];
          const endRef: readonly [number, number] = isCurved
            ? [c2x, c2y]
            : [
                el.x + el.points[el.points.length - 2]![0],
                el.y + el.points[el.points.length - 2]![1],
              ];
          return (
            <>
              {isCurved ? (
                <path
                  d={`M ${x0},${y0} C ${c1x},${c1y} ${c2x},${c2y} ${x1},${y1}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={sw}
                  strokeLinecap="round"
                  strokeDasharray={dash}
                />
              ) : (
                <polyline
                  points={el.points.map(([px, py]) => `${el.x + px},${el.y + py}`).join(" ")}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={dash}
                />
              )}
              {el.type === "arrow" &&
                el.startArrowhead &&
                renderCanvasArrowhead([x0, y0], startRef, el.startArrowhead, stroke, sw, `${el.id}_sh`)}
              {el.type === "arrow" &&
                (el.endArrowhead === undefined ? "arrow" : el.endArrowhead) &&
                renderCanvasArrowhead(
                  [x1, y1],
                  endRef,
                  el.endArrowhead === undefined ? "arrow" : el.endArrowhead,
                  stroke,
                  sw,
                  `${el.id}_eh`,
                )}
            </>
          );
        })()}
      {el.type === "text" && !editing && Boolean(el.customData?.chip) && (
        <rect
          x={el.x}
          y={el.y}
          width={el.width}
          height={el.height}
          rx={Math.min(el.height / 2, 12)}
          fill={canvasTheme.light.chip.fill}
          stroke={canvasTheme.light.chip.stroke}
          strokeWidth={1}
        />
      )}
      {el.type === "text" && !editing && (
        <text
          fontFamily={fontStackForFamily(el.fontFamily)}
          fontSize={el.fontSize ?? 16}
          fontWeight={typeof el.customData?.fontWeight === "number" ? el.customData.fontWeight : undefined}
          fill={stroke}
          textAnchor={
            el.textAlign === "left"
              ? "start"
              : el.textAlign === "right"
                ? "end"
                : "middle"
          }
        >
          {textLines(el).map((line, idx, arr) => {
            const fs = el.fontSize ?? 16;
            const step = fs * (el.lineHeight ?? 1.25);
            const tx =
              el.textAlign === "left"
                ? el.x
                : el.textAlign === "right"
                  ? el.x + el.width
                  : el.x + el.width / 2;
            const startY =
              el.verticalAlign === "top"
                ? el.y + fs
                : el.verticalAlign === "bottom"
                  ? el.y + el.height - arr.length * step + fs
                  : el.y + (el.height - arr.length * step) / 2 + fs * 0.85;
            return (
              <tspan key={idx} x={tx} y={startY + idx * step}>
                {line || " "}
              </tspan>
            );
          })}
        </text>
      )}
      {el.type === "image" && imageUrl && (
        <image
          x={el.x}
          y={el.y}
          width={el.width}
          height={el.height}
          href={imageUrl}
          preserveAspectRatio="none"
        />
      )}
    </g>
  );
});

export interface CanvasElementsProps {
  elements: readonly CanvasElement[];
  files: BinaryFiles;
  editingId: string | null;
  /** Elements present when the board opened; these never animate in. */
  initialIds: ReadonlySet<string>;
}

/** Everything drawn on the board. Pan and zoom only change the parent's transform. */
export const CanvasElements = memo(function CanvasElements({ elements, files, editingId, initialIds }: CanvasElementsProps) {
  // Agent-made elements fade + scale in once, when they arrive in this session
  // (not on reload). Keyed on customData.createdBy (ADR-017); the "ai_" id
  // prefix is the old engine's marker. TODO(agent/ai merge): drop the prefix.
  const appearsAsAgent = (el: CanvasElement) =>
    !el.angle && !initialIds.has(el.id) && !el.customData?.settled && (el.customData?.createdBy === "agent" || el.id.startsWith("ai_"));

  return (
    <>
      <defs>
        <filter id="glass-shadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor={canvasColors.glassShadow} floodOpacity="0.14" />
        </filter>
        {elements
          .filter((el) => el.fillStyle === "glass")
          .map((el) => (
            <GlassDefs key={`glass-defs-${el.id}`} el={el} />
          ))}
        {elements
          .filter(
            (el) =>
              (el.fillStyle === "hachure" || el.fillStyle === "cross-hatch") &&
              el.backgroundColor &&
              el.backgroundColor !== "transparent",
          )
          .map((el) => (
            <FillPattern key={`pat-${el.id}`} el={el} />
          ))}
      </defs>
      {elements.map((el) => (
        <ElementView
          key={el.id}
          el={el}
          editing={editingId === el.id}
          agentIn={appearsAsAgent(el)}
          imageUrl={el.fileId ? files[el.fileId]?.dataURL : undefined}
        />
      ))}
    </>
  );
});
