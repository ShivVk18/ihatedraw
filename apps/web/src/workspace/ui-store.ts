"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { SortKey } from "./tree";

export type ItemRef = { kind: "folder" | "drawing"; id: string };

/**
 * Where an inline rename is shown. The same item can be visible in several
 * places at once (tree row, grid card, "recent" card), but only one input may
 * exist or they steal focus from each other.
 */
export type Surface = "tree" | "grid" | "recent" | "pinned" | "header";
export type RenameTarget = { id: string; surface: Surface };

export type PaletteMode = "search" | "create";
export type GalleryView = "grid" | "list";

interface UiState {
  /** Expanded folder ids in the explorer (persisted across reloads). */
  expanded: Record<string, true>;
  /** Desktop sidebar collapsed to an icon rail (persisted). */
  sidebarCollapsed: boolean;
  /** Folder details panel on folder pages (persisted). */
  detailsOpen: boolean;
  sort: SortKey;
  view: GalleryView;

  renaming: RenameTarget | null;
  /** Permanent deletion confirmation (only reachable from the trash). */
  deleteTarget: ItemRef | null;
  moveTarget: ItemRef | null;
  customizeTarget: string | null;
  palette: PaletteMode | null;
  shortcutsOpen: boolean;
  mobileSidebarOpen: boolean;

  toggleExpanded(id: string): void;
  setExpanded(id: string, open: boolean): void;
  expandPath(ids: string[]): void;
  setSidebarCollapsed(collapsed: boolean): void;
  setDetailsOpen(open: boolean): void;
  setSort(sort: SortKey): void;
  setView(view: GalleryView): void;
  setRenaming(target: RenameTarget | null): void;
  setDeleteTarget(t: ItemRef | null): void;
  setMoveTarget(t: ItemRef | null): void;
  setCustomizeTarget(id: string | null): void;
  openPalette(mode: PaletteMode | null): void;
  setShortcutsOpen(open: boolean): void;
  setMobileSidebarOpen(open: boolean): void;
}

let hydrated = false;

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      expanded: {},
      sidebarCollapsed: false,
      detailsOpen: false,
      sort: "updated",
      view: "grid",
      renaming: null,
      deleteTarget: null,
      moveTarget: null,
      customizeTarget: null,
      palette: null,
      shortcutsOpen: false,
      mobileSidebarOpen: false,

      toggleExpanded: (id) =>
        set((s) => {
          const expanded = { ...s.expanded };
          if (expanded[id]) delete expanded[id];
          else expanded[id] = true;
          return { expanded };
        }),
      setExpanded: (id, open) =>
        set((s) => {
          if (Boolean(s.expanded[id]) === open) return s;
          const expanded = { ...s.expanded };
          if (open) expanded[id] = true;
          else delete expanded[id];
          return { expanded };
        }),
      expandPath: (ids) =>
        set((s) => {
          if (ids.every((id) => s.expanded[id])) return s;
          const expanded = { ...s.expanded };
          for (const id of ids) expanded[id] = true;
          return { expanded };
        }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
      setSort: (sort) => set({ sort }),
      setView: (view) => set({ view }),
      setRenaming: (renaming) => set({ renaming }),
      setDeleteTarget: (deleteTarget) => set({ deleteTarget }),
      setMoveTarget: (moveTarget) => set({ moveTarget }),
      setCustomizeTarget: (customizeTarget) => set({ customizeTarget }),
      openPalette: (palette) => set({ palette }),
      setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
      setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
    }),
    {
      name: "ihatedraw.ui",
      version: 1,
      // Rehydrated by WorkspaceProvider after mount, so the first client render
      // matches the server render (no hydration mismatch for the sidebar width).
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window === "undefined"
          ? // SSR has no real localStorage; fall back to an in-memory no-op.
            { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
          : {
              getItem: (k) => window.localStorage.getItem(k),
              // Child effects run before the provider rehydrates; without this
              // guard their (no-op) updates would overwrite the saved state
              // with defaults.
              setItem: (k, v) => {
                if (hydrated) window.localStorage.setItem(k, v);
              },
              removeItem: (k) => window.localStorage.removeItem(k),
            },
      ),
      onRehydrateStorage: () => () => {
        hydrated = true;
      },
      partialize: (s) => ({
        expanded: s.expanded,
        sidebarCollapsed: s.sidebarCollapsed,
        detailsOpen: s.detailsOpen,
        sort: s.sort,
        view: s.view,
      }),
      // v0 only stored `expanded`; keep it and take defaults for the rest.
      migrate: (persisted) => persisted as Partial<UiState>,
    },
  ),
);

/** Selector hook: is `id` being renamed on `surface`? */
export const useIsRenaming = (id: string, surface: Surface) =>
  useUi((s) => s.renaming?.id === id && s.renaming.surface === surface);
