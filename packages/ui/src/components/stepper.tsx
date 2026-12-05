import * as React from "react";
import { cn } from "../lib/utils";

/** Step progress: "STEP 2 OF 4" plus a hatch-filled bar. */
export function Stepper({ step, total, className }: { step: number; total: number; className?: string }) {
  const pct = Math.round((step / total) * 100);
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span className="type-label text-ink-3 uppercase">
        Step {step} of {total}
      </span>
      <div
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={step}
        className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div className="hatch h-full rounded-full transition-[width] duration-200 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
