import * as React from "react";
import { cn } from "../lib/utils";

/** Labeled progress bar filled with the signature diagonal hatch. */
export function HatchBar({
  label,
  value,
  max,
  className,
}: {
  label: React.ReactNode;
  value: number;
  max: number;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-ink-2">{label}</span>
        <span className="font-mono text-[11px] text-ink-3 tabular-nums">
          {value}/{max}
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-label={typeof label === "string" ? label : undefined}
        className="h-2.5 overflow-hidden rounded-full bg-muted-bg"
      >
        <div className="hatch h-full rounded-full transition-[width] duration-200 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
