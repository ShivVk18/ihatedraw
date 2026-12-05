"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** Accessible name when the label is an icon. */
  ariaLabel?: string;
}

/** Segmented control in a white rounded rectangle; the active segment is an ink rounded rectangle. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("inline-flex items-center gap-0.5 rounded-[12px] border border-line bg-panel p-1 shadow-card", className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            aria-label={o.ariaLabel}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-8 rounded-[8px] px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 ease-out",
              active ? "bg-ink text-panel" : "text-ink-3 hover:bg-muted-bg hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
