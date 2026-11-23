"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useUi } from "../ui-store";
import { NewMenu, Sidebar, useCurrentFolderId } from "./Sidebar";
import { Breadcrumbs, Kbd } from "./primitives";

/**
 * App frame: a slim sidebar on the warm canvas, and the page as an inset
 * sheet beside it. Below `md` the sidebar becomes a drawer.
 */
export function WorkspaceLayout({ children }: { children: ReactNode }) {
  const mobileOpen = useUi((s) => s.mobileSidebarOpen);
  const setMobileOpen = useUi((s) => s.setMobileSidebarOpen);
  const pathname = usePathname();

  // Close the mobile drawer after navigating.
  useEffect(() => setMobileOpen(false), [pathname, setMobileOpen]);

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas">
      <Sidebar className="max-md:hidden" />
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-[rgb(31_26_20/0.3)] animate-in fade-in-0"
            onClick={() => setMobileOpen(false)}
          />
          <Sidebar forceExpanded className="relative z-10 h-full shadow-float animate-in duration-200 slide-in-from-left" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 md:py-2 md:pr-2">
        <main className="relative flex min-w-0 flex-1 overflow-hidden bg-background md:rounded-xl md:shadow-card md:ring-1 md:ring-hairline">
          {children}
        </main>
      </div>
    </div>
  );
}

export function SearchTrigger({ className }: { className?: string }) {
  const openPalette = useUi((s) => s.openPalette);
  return (
    <>
      <button
        type="button"
        onClick={() => openPalette("search")}
        className={cn(
          "group flex h-8 w-56 items-center gap-2 rounded-md bg-surface px-2.5 text-[13px] text-faint shadow-card ring-1 ring-hairline outline-none transition-colors hover:text-muted-foreground hover:ring-input focus-visible:ring-2 focus-visible:ring-ring max-lg:hidden",
          className,
        )}
      >
        <Search className="size-3.5" />
        <span className="flex-1 text-left">Search…</span>
        <Kbd>⌘K</Kbd>
      </button>
      <Button variant="ghost" size="icon-sm" aria-label="Search" className="lg:hidden" onClick={() => openPalette("search")}>
        <Search />
      </Button>
    </>
  );
}

/**
 * The sticky strip at the top of every page: breadcrumbs on the left,
 * search and the quick-create menu on the right.
 */
export function PageHeader({ folderId, crumbs, actions }: { folderId?: string | null; crumbs?: ReactNode; actions?: ReactNode }) {
  const setMobileOpen = useUi((s) => s.setMobileSidebarOpen);
  const currentFolderId = useCurrentFolderId();
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-hairline bg-background/95 px-3 sm:px-4">
      <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
        <Menu />
      </Button>
      <div className="min-w-0 flex-1">
        {crumbs ?? <Breadcrumbs folderId={folderId ?? null} className="max-sm:[&_li:not(:last-child)]:hidden" />}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {actions}
        <SearchTrigger />
        <NewMenu folderId={folderId === undefined ? currentFolderId : folderId} align="end">
          <Button variant="brand" size="sm" className="gap-1 pr-2.5 pl-2">
            <Plus /> New
          </Button>
        </NewMenu>
      </div>
    </header>
  );
}

/** Scroll container + centred content column for workspace pages. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-page-scroll>
      <div className={cn("mx-auto w-full max-w-[1180px] px-4 pt-8 pb-20 sm:px-8 sm:pt-10", className)}>{children}</div>
    </div>
  );
}

/** Large page title block. */
export function PageTitle({ eyebrow, title, description, children }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 animate-rise">
      <div className="min-w-0 max-w-2xl">
        {eyebrow && <div className="mb-2 text-[12.5px] text-muted-foreground">{eyebrow}</div>}
        <h1 className="font-display text-[28px] leading-[1.15] font-semibold tracking-[-0.025em] text-balance">{title}</h1>
        {description && <div className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/** Column wrapper so pages can host the header, the body and an optional right panel. */
export function PageFrame({ children, panel }: { children: ReactNode; panel?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      {panel}
    </div>
  );
}
