"use client";

import { motion } from "motion/react";

/**
 * Pip, the drawing mascot: a small ink robot with a lime visor and a blue
 * pencil. Presentational only: the composer decides where Pip is and which
 * state it is in; this component draws the face and the small part motions.
 * Every animation is transform or opacity.
 */

export type PipExpression = "neutral" | "look" | "closed" | "happy" | "cross";

export interface PipProps {
  size?: number;
  expression?: PipExpression;
  /** No motion at all (reduced motion, lite mode). */
  still?: boolean;
  /** 1 faces right (pencil hand on the right), -1 faces left. */
  facing?: 1 | -1;
  /** Change the number to wiggle the pencil once. */
  wiggle?: number;
  /** Change the number to blink the antenna twice. */
  antennaBlink?: number;
  /** Change the number to shake the head (error). */
  shake?: number;
  /** Wave the arm and pencil (done). */
  waving?: boolean;
  /** Hide the ground shadow (inside the bar). */
  shadow?: boolean;
  className?: string;
}

const LIME = "var(--agent)";
const INK = "var(--pip-ink)";
const VISOR = "var(--pip-visor)";
const ACCENT = "var(--pip-pencil)";

/** Shared SVG transform setup: rotate/scale around a point given in view-box units. */
const origin = (x: number, y: number) => ({ transformBox: "view-box" as const, transformOrigin: `${x}px ${y}px` });

export function Pip({
  size = 56,
  expression = "neutral",
  still = false,
  facing = 1,
  wiggle = 0,
  antennaBlink = 0,
  shake = 0,
  waving = false,
  shadow = true,
  className,
}: PipProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      role="img"
      aria-label="Pip, the SketchDoc assistant"
      data-pip-expression={expression}
      className={className}
      style={{ overflow: "visible" }}
    >
      {shadow && <ellipse id="pip-shadow" cx="32" cy="59" rx="13" ry="2.6" fill={INK} opacity=".15" />}
      <motion.g
        id="pip"
        style={origin(32, 34)}
        initial={false}
        animate={{ scaleX: facing }}
        transition={still ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 24 }}
      >
        <motion.g
          key={`shake-${shake}`}
          style={origin(32, 34)}
          initial={false}
          animate={!still && shake > 0 ? { x: [0, -4, 4, -4, 4, -4, 4, 0] } : { x: 0 }}
          transition={{ duration: 0.5, ease: "easeInOut" }}
        >
          <line x1="32" y1="15" x2="32" y2="7" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
          <motion.circle
            key={`antenna-${antennaBlink}`}
            id="pip-antenna"
            cx="32"
            cy="6"
            r="3.5"
            fill={LIME}
            initial={false}
            animate={!still && antennaBlink > 0 ? { opacity: [1, 0.15, 1, 0.15, 1] } : { opacity: 1 }}
            transition={{ duration: 0.5, ease: "linear" }}
          />
          <path id="pip-body" d="M14 35c0-11 8-20 18-20s18 9 18 20v5c0 8-6 13-13 13H27c-7 0-13-5-13-13z" fill={INK} />
          <rect id="pip-visor" x="20" y="27" width="24" height="14" rx="7" fill={VISOR} />
          <PipEyes expression={expression} still={still} />
          <path id="pip-mouth" d={expression === "happy" ? "M28.5 44.5q3.5 3 7 0" : "M29 45q3 2 6 0"} stroke={LIME} strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </motion.g>
        {/* Arm and pencil wave together from the shoulder. */}
        <motion.g
          style={origin(46, 43)}
          initial={false}
          animate={!still && waving ? { rotate: [0, -28, 6, -28, 0] } : { rotate: 0 }}
          transition={{ duration: 0.7, ease: "easeInOut" }}
        >
          <path id="pip-arm" d="M46 43q4-1 5 2" stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" />
          <motion.g
            key={`wiggle-${wiggle}`}
            style={origin(50.5, 45)}
            initial={false}
            animate={!still && wiggle > 0 ? { rotate: [0, 8, -8, 0] } : { rotate: 0 }}
            transition={{ duration: 0.16, ease: "easeInOut" }}
          >
            <g id="pip-pencil" transform="rotate(-35 50 45)">
              <rect x="48" y="37" width="5" height="16" rx="1.5" fill={ACCENT} />
              <path d="M48 53h5l-2.5 5z" fill="var(--pip-tip)" />
              <path d="M49.6 56.2h1.8l-.9 1.8z" fill={INK} />
            </g>
          </motion.g>
        </motion.g>
      </motion.g>
    </svg>
  );
}

function PipEyes({ expression, still }: { expression: PipExpression; still: boolean }) {
  const line = { stroke: LIME, strokeWidth: 1.8, fill: "none", strokeLinecap: "round" as const };
  if (expression === "closed") {
    return (
      <g data-eyes="closed">
        <path id="pip-eye-l" d="M24.4 34.5h5.2" {...line} />
        <path id="pip-eye-r" d="M34.4 34.5h5.2" {...line} />
      </g>
    );
  }
  if (expression === "happy") {
    return (
      <g data-eyes="happy">
        <path id="pip-eye-l" d="M24.4 35.5q2.6-4 5.2 0" {...line} />
        <path id="pip-eye-r" d="M34.4 35.5q2.6-4 5.2 0" {...line} />
      </g>
    );
  }
  if (expression === "cross") {
    return (
      <g data-eyes="cross">
        <path id="pip-eye-l" d="M25.2 32.2l3.6 3.6M28.8 32.2l-3.6 3.6" {...line} />
        <path id="pip-eye-r" d="M35.2 32.2l3.6 3.6M38.8 32.2l-3.6 3.6" {...line} />
      </g>
    );
  }
  const looking = expression === "look" && !still;
  return (
    <motion.g
      data-eyes="open"
      initial={false}
      animate={looking ? { x: [0, -1.8, -1.8, 1.8, 1.8, 0] } : { x: 0 }}
      transition={looking ? { duration: 2.4, times: [0, 0.1, 0.45, 0.55, 0.9, 1], repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
    >
      <ellipse id="pip-eye-l" cx="27" cy="34" rx="2.6" ry="3.2" fill={LIME} />
      <ellipse id="pip-eye-r" cx="37" cy="34" rx="2.6" ry="3.2" fill={LIME} />
    </motion.g>
  );
}

/**
 * Where the pencil tip sits in Pip's own 64×64 box (after the -35° tilt).
 * The overlay uses it to put the tip on a card's corner.
 */
export const PIP_PENCIL_TIP = { x: 57.9, y: 55.4 } as const;
