"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { cn } from "../lib/utils";

export type ToolDockOrientation = "vertical" | "horizontal" | "responsive";

const ORIENTATION: Record<ToolDockOrientation, string> = {
  vertical: "w-[56px] flex-col",
  horizontal: "h-[56px] flex-row overflow-x-auto",
  /** Vertical from 640 px up, a horizontal bar below. */
  responsive: "w-[56px] flex-col max-sm:h-[56px] max-sm:w-auto max-sm:flex-row max-sm:overflow-x-auto",
};

/**
 * White dock of 44 px icon tools. A real toolbar: arrow keys move focus
 * between tools (roving focus), Home/End jump to the ends.
 */
export function ToolDock({
  className,
  children,
  orientation = "vertical",
  onKeyDown,
  ...props
}: React.ComponentProps<"nav"> & { orientation?: ToolDockOrientation }) {
  const ref = React.useRef<HTMLElement>(null);
  const handleKey = (e: React.KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    const keys = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key) || !ref.current) return;
    const buttons = Array.from(ref.current.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };
  return (
    <nav
      ref={ref}
      role="toolbar"
      aria-orientation={orientation === "horizontal" ? "horizontal" : "vertical"}
      onKeyDown={handleKey}
      data-orientation={orientation}
      className={cn(
        "group/dock flex items-center gap-0.5 overflow-y-auto rounded-[20px] border border-border bg-panel p-1.5 shadow-lift select-none [scrollbar-width:none]",
        ORIENTATION[orientation],
        className,
      )}
      {...props}
    >
      {children}
    </nav>
  );
}

export function ToolDockSeparator() {
  return (
    <div
      aria-hidden
      className="my-1 h-px w-6 shrink-0 bg-border group-data-[orientation=horizontal]/dock:mx-1 group-data-[orientation=horizontal]/dock:my-0 group-data-[orientation=horizontal]/dock:h-6 group-data-[orientation=horizontal]/dock:w-px max-sm:group-data-[orientation=responsive]/dock:mx-1 max-sm:group-data-[orientation=responsive]/dock:my-0 max-sm:group-data-[orientation=responsive]/dock:h-6 max-sm:group-data-[orientation=responsive]/dock:w-px"
    />
  );
}

export const toolDockButtonClass = (active: boolean) =>
  cn(
    "relative grid size-11 shrink-0 place-items-center rounded-[14px] transition-colors duration-150 ease-out",
    active ? "bg-accent-soft text-accent-hover" : "text-ink-3 hover:bg-muted hover:text-ink",
  );

export const ToolDockButton = React.forwardRef<
  HTMLButtonElement,
  {
    label: string;
    shortcut?: string;
    icon: LucideIcon | React.ComponentType<{ className?: string; strokeWidth?: number }>;
    active?: boolean;
    testId?: string;
  } & Omit<React.ComponentProps<"button">, "children">
>(function ToolDockButton({ label, shortcut, icon: Icon, active = false, testId, className, ...props }, ref) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          aria-label={label}
          aria-pressed={active}
          data-testid={testId}
          className={cn(toolDockButtonClass(active), className)}
          {...props}
        >
          <Icon strokeWidth={1.75} className="size-[18px]" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut && <span className="kbd">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  );
});
