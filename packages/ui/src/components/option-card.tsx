"use client";

import * as React from "react";
import { cn } from "../lib/utils";

/** A radio choice drawn as a card. Wrap a set in <fieldset> with a <legend>. */
export function OptionCard({
  name,
  value,
  checked,
  onChange,
  title,
  description,
  icon,
  className,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "relative flex min-h-[64px] cursor-pointer items-start gap-3 rounded-[16px] border bg-panel p-4 text-left shadow-card transition-[border-color,box-shadow,transform] duration-150 ease-out hover:-translate-y-px has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
        checked ? "border-accent ring-2 ring-accent/25" : "border-border",
        className,
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="sr-only"
      />
      {icon && (
        <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-[12px]", checked ? "bg-accent-soft text-accent-hover" : "bg-muted text-ink-3")}>
          {icon}
        </span>
      )}
      <span className="min-w-0">
        <span className="block text-[14.5px] font-semibold text-ink">{title}</span>
        {description && <span className="mt-0.5 block text-[13px] leading-snug text-ink-3">{description}</span>}
      </span>
    </label>
  );
}
