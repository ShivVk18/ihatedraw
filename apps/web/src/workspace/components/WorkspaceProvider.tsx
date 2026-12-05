"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LabelsProvider } from "@sketchdoc/ui/labels";
import { useMode, useProfile } from "@/features/profile/store";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { useWorkspaceActions } from "../actions";
import { useCurrentFolderId } from "./Sidebar";
import { CommandPalette, MoveDialog, ShortcutsDialog } from "./CommandPalette";
import { CustomizeFolderDialog } from "./FolderAppearance";

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

const GO_TO: Record<string, string> = {
  h: "/",
  p: "/projects",
  r: "/recent",
  f: "/favorites",
  t: "/trash",
  s: "/settings",
};

/** Loads the workspace once and hosts global dialogs + keyboard shortcuts. */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const load = useWorkspace((s) => s.load);
  const actions = useWorkspaceActions();
  const currentFolderId = useCurrentFolderId();
  const pathname = usePathname();
  const inEditor = pathname.startsWith("/d/");
  const pendingG = useRef<number | null>(null);

  const router = useRouter();
  const profileStatus = useProfile((s) => s.status);
  const onboarded = useProfile((s) => Boolean(s.profile.onboardedAt));
  const { mode, technical } = useMode();

  useEffect(() => {
    void useProfile.getState().load();
  }, []);

  // First run: ask what SketchDoc is for. Boards opened from a link are never interrupted.
  useEffect(() => {
    if (profileStatus === "ready" && !onboarded && !inEditor && pathname !== "/welcome") router.replace("/welcome");
  }, [profileStatus, onboarded, inEditor, pathname, router]);

  useEffect(() => {
    void useUi.persist.rehydrate();
    if (useWorkspace.getState().loadState === "idle") void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // In the editor the canvas owns the keyboard (⌘K opens the AI command palette).
      if (inEditor || e.defaultPrevented) return;
      const ui = useUi.getState();
      const mod = e.metaKey || e.ctrlKey;
      // Closing dialogs linger in the DOM while they animate out, so only count open ones.
      const dialogOpen = Boolean(
        ui.palette ||
          ui.moveTarget ||
          ui.customizeTarget ||
          ui.shortcutsOpen ||
          document.querySelector(":is([role=dialog],[role=alertdialog],[role=menu])[data-state=open]"),
      );

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ui.openPalette(ui.palette ? null : "search");
        return;
      }
      if (mod && e.key === "\\") {
        e.preventDefault();
        ui.setSidebarCollapsed(!ui.sidebarCollapsed);
        return;
      }
      if (isTypingTarget(e.target) || mod || dialogOpen) return;

      if (e.altKey && e.code === "KeyN") {
        e.preventDefault();
        if (e.shiftKey) void actions.newFolder(currentFolderId);
        else void actions.newDrawing(currentFolderId);
        return;
      }
      if (e.altKey) return;

      const key = e.key.toLowerCase();
      if (pendingG.current !== null) {
        window.clearTimeout(pendingG.current);
        pendingG.current = null;
        const href = GO_TO[key];
        if (href) {
          e.preventDefault();
          actions.navigate(href);
        }
        return;
      }
      if (key === "g") {
        pendingG.current = window.setTimeout(() => (pendingG.current = null), 1200);
      } else if (e.key === "?") {
        e.preventDefault();
        ui.setShortcutsOpen(true);
      } else if (key === "n") {
        e.preventDefault();
        ui.openPalette("create");
      } else if (e.key === "/") {
        e.preventDefault();
        ui.openPalette("search");
      } else if (key === "i" && pathname.startsWith("/folders/")) {
        e.preventDefault();
        ui.setDetailsOpen(!ui.detailsOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, currentFolderId, inEditor, pathname]);

  return (
    <LabelsProvider mode={mode} technical={technical}>
      {children}
      <CommandPalette />
      <MoveDialog />
      <ShortcutsDialog />
      <CustomizeFolderDialog />
    </LabelsProvider>
  );
}
