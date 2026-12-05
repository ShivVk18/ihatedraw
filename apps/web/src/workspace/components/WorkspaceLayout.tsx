"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useTheme } from "next-themes";
import { Menu, Moon, Plus, Search, Settings, Sun, Trash2 } from "lucide-react";
import { Button } from "@sketchdoc/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@sketchdoc/ui/components/dropdown-menu";
import { PillNav } from "@sketchdoc/ui/components/pill-nav";
import { Avatar } from "@sketchdoc/ui/components/agent-pill";
import { useWorkspace } from "../store";
import { cn } from "@sketchdoc/ui/lib/utils";
import { useUi } from "../ui-store";
import { NewMenu, Sidebar, useCurrentFolderId } from "./Sidebar";
import { Breadcrumbs, LogoTile } from "./primitives";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/recent", label: "Boards" },
  { href: "/projects", label: "Projects" },
  { href: "/favorites", label: "Favorites" },
] as const;

function isActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  if (href === "/projects") return pathname.startsWith("/projects") || pathname.startsWith("/folders");
  return pathname.startsWith(href);
}

/** Top bar shared by every workspace page: logo, pill nav, search, account. */
function AppHeader() {
  const pathname = usePathname();
  const setMobileOpen = useUi((s) => s.setMobileSidebarOpen);
  const openPalette = useUi((s) => s.openPalette);
  const workspaceName = useWorkspace((s) => s.settings.workspaceName);
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-4 pb-3 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="flex min-w-0 items-center gap-2">
        {pathname !== "/" && (
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
            className="grid size-9 place-items-center rounded-full text-ink-3 hover:bg-panel hover:text-ink md:hidden"
          >
            <Menu className="size-4" strokeWidth={1.75} />
          </button>
        )}
        <Link href="/" aria-label="SketchDoc home" className="rounded-[12px]">
          <LogoTile />
        </Link>
      </div>

      <PillNav
        items={NAV.map((n) => ({ ...n, active: isActive(n.href, pathname) }))}
        className="max-lg:order-last max-lg:w-full max-lg:overflow-x-auto lg:justify-self-center [&_ul]:max-lg:flex-nowrap"
      />

      <div className="ml-auto flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => openPalette("search")}
          className="inline-flex h-10 items-center gap-2.5 rounded-full border border-border bg-panel pr-2 pl-3.5 text-[13px] text-ink-3 shadow-card transition-colors duration-150 hover:text-ink"
        >
          <Search className="size-4" strokeWidth={1.75} />
          <span className="max-sm:sr-only">Search</span>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-ink-3">⌘K</span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Account and settings" className="rounded-full">
              <Avatar name={workspaceName} size={36} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="truncate font-mono text-[11px] font-medium text-muted-foreground">{workspaceName}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
              {resolvedTheme === "dark" ? <Sun /> : <Moon />} {resolvedTheme === "dark" ? "Light" : "Dark"} theme
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/trash">
                <Trash2 /> Trash
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings">
                <Settings /> Settings
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

/**
 * App frame: a global header on the cool app background. Home is an open
 * page; every other page gets the folder sidebar and a floating white panel.
 * Below `md` the sidebar becomes a drawer.
 */
export function WorkspaceLayout({ children }: { children: ReactNode }) {
  const mobileOpen = useUi((s) => s.mobileSidebarOpen);
  const setMobileOpen = useUi((s) => s.setMobileSidebarOpen);
  const pathname = usePathname();
  const home = pathname === "/";

  // Close the mobile drawer after navigating.
  useEffect(() => setMobileOpen(false), [pathname, setMobileOpen]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app">
      <AppHeader />
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-ink/30 animate-in fade-in-0"
            onClick={() => setMobileOpen(false)}
          />
          <Sidebar forceExpanded className="relative z-10 h-full shadow-composer animate-in duration-200 slide-in-from-left" />
        </div>
      )}
      <div className={cn("flex min-h-0 flex-1", !home && "gap-3 px-3 pb-3 sm:px-4 sm:pb-4")}>
        {!home && <Sidebar className="rounded-[var(--radius-panel)] max-md:hidden" />}
        <main
          className={cn(
            "relative flex min-w-0 flex-1 overflow-hidden",
            !home && "rounded-[var(--radius-panel)] border border-border bg-panel",
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export function SearchTrigger({ className }: { className?: string }) {
  const openPalette = useUi((s) => s.openPalette);
  return (
    <Button variant="ghost" size="icon-sm" aria-label="Search" className={cn("rounded-full", className)} onClick={() => openPalette("search")}>
      <Search />
    </Button>
  );
}

/**
 * The sticky strip at the top of every page: breadcrumbs on the left,
 * search and the quick-create menu on the right.
 */
export function PageHeader({ folderId, crumbs, actions }: { folderId?: string | null; crumbs?: ReactNode; actions?: ReactNode }) {
  const currentFolderId = useCurrentFolderId();
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-panel/95 px-4 sm:px-6">
      <div className="min-w-0 flex-1">
        {crumbs ?? <Breadcrumbs folderId={folderId ?? null} className="max-sm:[&_li:not(:last-child)]:hidden" />}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {actions}
        <NewMenu folderId={folderId === undefined ? currentFolderId : folderId} align="end">
          <Button variant="brand" size="sm" className="gap-1 rounded-full pr-3 pl-2.5">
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
        {eyebrow && <div className="type-label mb-2 text-ink-3 uppercase">{eyebrow}</div>}
        <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-0.025em] text-balance">{title}</h1>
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
