"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "../lib/utils";

export interface PillNavItem {
  href: string;
  label: string;
  active?: boolean;
}

/** White rounded-rectangle navigation; the current page is an ink rounded rectangle. */
export function PillNav({ items, label = "Main", className }: { items: readonly PillNavItem[]; label?: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("rounded-[12px] border border-line bg-panel p-1 shadow-card", className)}>
      <ul className="flex flex-wrap items-center gap-0.5">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center rounded-[8px] px-3.5 text-[13px] font-medium transition-colors duration-150 ease-out",
                item.active ? "bg-ink text-panel" : "text-ink-3 hover:bg-muted-bg hover:text-ink",
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
