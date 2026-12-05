import * as React from "react";
import { cn } from "../lib/utils";

/**
 * Floating surface. `panel` is the white 26px sheet (canvas, spec doc);
 * `section` is the subtle 28px well used to group content on a page.
 */
export function Panel({
  variant = "panel",
  className,
  ...props
}: React.ComponentProps<"div"> & { variant?: "panel" | "section" }) {
  return (
    <div
      data-slot="panel"
      className={cn(
        variant === "panel"
          ? "rounded-[var(--radius-panel)] border border-border bg-panel"
          : "rounded-[var(--radius-section)] bg-subtle",
        className,
      )}
      {...props}
    />
  );
}
