"use client";

/**
 * The only component that renders <Excalidraw>. It curates Excalidraw's own
 * chrome through its public API: a trimmed main menu (no file/theme/social
 * items, since the editor shell owns those), no welcome screen (the shell shows
 * its own empty-canvas hint) and the host's theme. Excalidraw's tools and
 * drawing interactions are untouched; visual alignment happens through its
 * CSS custom properties in globals.css (`.ihd-canvas`).
 */
import "@excalidraw/excalidraw/index.css";
import dynamic from "next/dynamic";
import type { ComponentProps } from "react";

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}

type ExcalidrawProps = ComponentProps<typeof import("@excalidraw/excalidraw").Excalidraw>;

const Excalidraw = dynamic(
  async () => {
    // Self-hosted fonts (copied to /public by scripts/copy-excalidraw-assets.mjs).
    window.EXCALIDRAW_ASSET_PATH = `${window.location.origin}/excalidraw-assets/`;
    const { Excalidraw, MainMenu } = await import("@excalidraw/excalidraw");

    function CuratedExcalidraw(props: ExcalidrawProps) {
      return (
        <Excalidraw {...props}>
          <MainMenu>
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
        </Excalidraw>
      );
    }
    return CuratedExcalidraw;
  },
  { ssr: false, loading: () => <div className="paper-dots h-full w-full animate-pulse" /> },
);

export type GridStyle = "crosshair" | "dots" | "lines" | "none";

export type ExcalidrawCanvasProps = Pick<
  ExcalidrawProps,
  "initialData" | "onChange" | "excalidrawAPI" | "name" | "viewModeEnabled"
> & {
  theme: "light" | "dark";
  gridStyle?: GridStyle;
};

export function ExcalidrawCanvas({ theme, gridStyle = "crosshair", ...props }: ExcalidrawCanvasProps) {
  return (
    <div className="ihd-canvas h-full w-full" data-grid={gridStyle} data-testid="excalidraw-host">
      <Excalidraw
        {...props}
        theme={theme}
        renderTopRightUI={() => null}
        UIOptions={{
          canvasActions: {
            // Saving is automatic and export lives in the editor shell.
            saveToActiveFile: false,
            loadScene: false,
            export: false,
            saveAsImage: false,
            toggleTheme: null,
          },
        }}
      />
    </div>
  );
}
