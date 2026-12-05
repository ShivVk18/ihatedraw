"use client";

/**
 * Minimal native HTML5 drag-and-drop for organising the workspace. No library:
 * the drop operations are "move into folder (or root)", "move to trash" and
 * "add to favorites" (boards only).
 */
import { useState, type DragEvent } from "react";
import { useWorkspace } from "./store";
import { canMoveFolder } from "./tree";
import type { ItemRef } from "./ui-store";

const MIME = "application/x-ihatedraw-item";
/** Drop-target id of the Trash nav item. */
export const TRASH_TARGET = "__trash__";
/** Drop-target id of the Favorites nav item. */
export const FAVORITES_TARGET = "__favorites__";

export type DropHandler = (item: ItemRef, targetFolderId: string | null) => void;

// dataTransfer contents are unreadable during dragover, so remember the item.
let dragging: ItemRef | null = null;

export function dragSourceProps(item: ItemRef) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      dragging = item;
      e.dataTransfer.setData(MIME, JSON.stringify(item));
      e.dataTransfer.effectAllowed = "move";
      e.stopPropagation();
      document.documentElement.dataset.dragging = item.kind;
    },
    onDragEnd: () => {
      dragging = null;
      delete document.documentElement.dataset.dragging;
    },
  };
}

function canDrop(item: ItemRef | null, target: string | null): boolean {
  if (!item) return false;
  const { folders, drawings } = useWorkspace.getState();
  if (target === TRASH_TARGET) return item.kind === "folder" ? Boolean(folders[item.id]) : Boolean(drawings[item.id]);
  if (target === FAVORITES_TARGET) return item.kind === "drawing" && Boolean(drawings[item.id]) && !drawings[item.id].isFavorite;
  if (item.kind === "folder") return canMoveFolder(folders, item.id, target);
  const d = drawings[item.id];
  return Boolean(d) && d.folderId !== target;
}

/**
 * Makes an element a drop target. `target` is a folder id, `null` for the
 * workspace root, `TRASH_TARGET`, `FAVORITES_TARGET`, or `undefined` to disable dropping.
 */
export function useDropTarget(target: string | null | undefined, onDrop: DropHandler | undefined) {
  const [isOver, setIsOver] = useState(false);
  const enabled = target !== undefined && onDrop !== undefined;
  return {
    isOver: enabled && isOver,
    dropProps: enabled
      ? {
          onDragOver: (e: DragEvent) => {
            if (!canDrop(dragging, target)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "move";
            if (!isOver) setIsOver(true);
          },
          onDragLeave: (e: DragEvent) => {
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setIsOver(false);
          },
          onDrop: (e: DragEvent) => {
            setIsOver(false);
            const raw = e.dataTransfer.getData(MIME);
            if (!raw) return;
            e.preventDefault();
            e.stopPropagation();
            const item = JSON.parse(raw) as ItemRef;
            dragging = null;
            delete document.documentElement.dataset.dragging;
            if (canDrop(item, target)) onDrop(item, target === TRASH_TARGET || target === FAVORITES_TARGET ? null : target);
          },
        }
      : {},
  };
}
