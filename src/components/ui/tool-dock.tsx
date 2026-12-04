"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Vertical white dock of 44px icon tools. */
export function ToolDock({ className, children, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      className={cn(
        "flex w-[56px] flex-col items-center gap-0.5 overflow-y-auto rounded-[20px] border border-line bg-panel p-1.5 shadow-lift select-none [scrollbar-width:none]",
        className,
      )}
      {...props}
    >
      {children}
    </nav>
  );
}

export function ToolDockSeparator() {
  return <div aria-hidden className="my-1 h-px w-6 shrink-0 bg-line" />;
}

export const toolDockButtonClass = (active: boolean) =>
  cn(
    "relative grid size-11 shrink-0 place-items-center rounded-[14px] transition-colors duration-150 ease-out",
    active ? "bg-brand-soft text-brand-ink" : "text-ink-3 hover:bg-muted-bg hover:text-ink",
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
