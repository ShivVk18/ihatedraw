"use client";

import type { AICursorState } from "./construction-controller";

export interface AICursorOverlayProps {
  cursor: AICursorState;
  viewport: { scrollX: number; scrollY: number; zoom: number };
}

export function AICursorOverlay({ cursor, viewport }: AICursorOverlayProps) {
  if (!cursor.visible) return null;

  const screenX = (cursor.x + viewport.scrollX) * viewport.zoom;
  const screenY = (cursor.y + viewport.scrollY) * viewport.zoom;

  return (
    <div
      aria-hidden
      data-testid="ai-cursor-overlay"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      <div
        style={{
          transform: `translate3d(${screenX}px, ${screenY}px, 0)`,
        }}
        className="absolute top-0 left-0 will-change-transform"
      >
        {/* Recognizable precision AI pointer */}
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          className="-translate-x-0.5 -translate-y-0.5 drop-shadow-xs"
        >
          <path
            d="M2.5 2L15 7.2L9.4 9.4L7.2 15L2.5 2Z"
            fill="#C94832"
            stroke="#FFFFFF"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>

        <div className="mt-0.5 ml-2.5 flex items-center gap-1 rounded border border-brand/30 bg-surface px-1.5 py-0.5 shadow-card">
          <span className="text-[10.5px] font-semibold text-brand-ink">SketchAI</span>
          {cursor.action && (
            <span className="type-meta text-[9.5px] text-muted-foreground">· {cursor.action}</span>
          )}
        </div>
      </div>
    </div>
  );
}
