import { create } from "zustand";
import type { CanvasDocument } from "@t3tools/contracts";
export const useCanvasRemote = create<{
  documents: Record<string, CanvasDocument>;
  errors: Record<string, string>;
  sceneVersions: Record<string, number>;
}>()(() => ({ documents: {}, errors: {}, sceneVersions: {} }));
export function canvasSyncError(key: string, message: string) {
  useCanvasRemote.setState((s) => ({ errors: { ...s.errors, [key]: message } }));
}
