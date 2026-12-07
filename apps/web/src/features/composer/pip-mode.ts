"use client";

import { useSyncExternalStore } from "react";
import type { BoardMode } from "@sketchdoc/ui/labels";
import { useComposer, type PipPhase } from "./store";

/**
 * How Pip is shown:
 * - full:   flies out of the bar and draws on the canvas
 * - lite:   low-end phones; stays in the bar at 32 px, opacity transitions only
 * - static: prefers-reduced-motion; still in the bar, text status + progress line
 * - off:    "Show Pip while generating" is off; text status + progress line only
 */
export type PipMode = "full" | "lite" | "static" | "off";

function subscribeMedia(query: string) {
  return (cb: () => void) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    const mql = window.matchMedia(query);
    mql.addEventListener("change", cb);
    return () => mql.removeEventListener("change", cb);
  };
}

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = subscribeMedia(REDUCED);
const getReduced = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(REDUCED).matches;

/** Low-end touch devices: little memory or few cores, or Data Saver on. */
export function isLiteDevice(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return true;
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const lowMemory = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2;
  const fewCores = typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4;
  return coarse && (lowMemory || fewCores);
}

const noop = () => () => {};

export function usePipMode(): PipMode {
  const showPip = useComposer((s) => s.prefs.showPip);
  const respectReduced = useComposer((s) => s.prefs.respectReducedMotion);
  const reduced = useSyncExternalStore(subscribeReduced, getReduced, () => false);
  const lite = useSyncExternalStore(noop, isLiteDevice, () => false);
  if (!showPip) return "off";
  if (respectReduced && reduced) return "static";
  if (lite) return "lite";
  return "full";
}

/** Short status for the bar and the live region. */
export function statusText(phase: PipPhase, progress: { done: number; total: number }, error: string | null): string {
  switch (phase) {
    case "waking":
    case "thinking":
      return "Thinking…";
    case "drawing":
      return progress.total > 0 ? `Drawing ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : "Drawing…";
    case "paused":
      return "Paused — click Pip to continue";
    case "done":
      return "Done";
    case "error":
      return error ?? "Something went wrong — try again";
    default:
      return "";
  }
}

/** What screen readers hear (aria-live="polite"). */
export function announcement(phase: PipPhase, progress: { done: number; total: number }, error: string | null): string {
  if (phase === "drawing" && progress.total > 0) {
    return `Drawing ${Math.min(progress.done + 1, progress.total)} of ${progress.total} cards`;
  }
  return statusText(phase, progress, error);
}

const FIELD_LINES: Partial<Record<BoardMode, string[]>> = {
  study: ["Reading your notes…", "Picking out the key ideas…", "Almost there…"],
  teaching: ["Planning the lesson flow…", "Finding the right shape…", "Almost there…"],
  research: ["Sorting the sources…", "Finding the right shape…", "Almost there…"],
  tech: ["Tracing the system…", "Finding the right shape…", "Almost there…"],
  team: ["Lining up the steps…", "Finding the right shape…", "Almost there…"],
  business: ["Mapping the plan…", "Finding the right shape…", "Almost there…"],
  design: ["Sketching the flow…", "Finding the right shape…", "Almost there…"],
};

/** Friendly lines Pip rotates when thinking takes more than 4 s. */
export function thinkingLines(mode: BoardMode): string[] {
  return FIELD_LINES[mode] ?? ["Reading your notes…", "Finding the right shape…", "Almost there…"];
}
