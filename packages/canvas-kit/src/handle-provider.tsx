"use client";

import * as React from "react";
import type { CanvasHandle } from "./handle";

const CanvasHandleContext = React.createContext<CanvasHandle | null>(null);

export function CanvasHandleProvider({ handle, children }: { handle: CanvasHandle | null; children: React.ReactNode }) {
  return <CanvasHandleContext.Provider value={handle}>{children}</CanvasHandleContext.Provider>;
}

/** The board's canvas handle; null until the canvas has mounted. */
export function useCanvasHandle(): CanvasHandle | null {
  return React.useContext(CanvasHandleContext);
}
