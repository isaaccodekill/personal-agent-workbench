import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { resolveCanvasFocus } from "./focus";
import type { CanvasFocusTarget, ThreadId } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveStorage } from "../../lib/storage";

export interface CanvasPin {
  id: string;
  x: number;
  y: number;
  threadId?: ThreadId | undefined;
  focus?: typeof CanvasFocusTarget.Type | undefined;
  comments: {
    id: string;
    text: string;
    agent: boolean;
    createdAt: number;
    role?: "user" | "agent" | undefined;
  }[];
}
export interface CanvasBoard {
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  pins: CanvasPin[];
  sources: { id: string; source: string }[];
}
export const emptyBoard: CanvasBoard = { elements: [], files: {}, pins: [], sources: [] };
interface BoardStore {
  boards: Record<string, CanvasBoard>;
  save: (key: string, patch: Partial<CanvasBoard>) => void;
  savePin: (key: string, pin: CanvasPin) => void;
}
export const useBoardStore = create<BoardStore>()(
  persist(
    (set) => ({
      boards: {},
      save: (key, patch) =>
        set((s) => ({
          boards: { ...s.boards, [key]: { ...(s.boards[key] ?? emptyBoard), ...patch } },
        })),
      savePin: (key, pin) =>
        set((s) => {
          const board = s.boards[key] ?? emptyBoard;
          const pins = board.pins.some((p) => p.id === pin.id)
            ? board.pins.map((p) => (p.id === pin.id ? pin : p))
            : [...board.pins, pin];
          return { boards: { ...s.boards, [key]: { ...board, pins } } };
        }),
    }),
    {
      name: "workbench:canvas:boards:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? null : window.localStorage),
      ),
      partialize: (s) => ({ boards: s.boards }),
    },
  ),
);

export function canvasContext(board: CanvasBoard, pin: Pick<CanvasPin, "x" | "y" | "focus">) {
  const elements = board.elements.filter((e) => !e.isDeleted);
  const nearby = [...elements]
    .sort(
      (a, b) =>
        Math.hypot(a.x + a.width / 2 - pin.x, a.y + a.height / 2 - pin.y) -
        Math.hypot(b.x + b.width / 2 - pin.x, b.y + b.height / 2 - pin.y),
    )
    .slice(0, 24);
  return JSON.stringify({
    focus: resolveCanvasFocus(board, pin),
    location: { x: pin.x, y: pin.y },
    nearbyElements: nearby.map((e) => ({
      id: e.id,
      type: e.type,
      x: e.x,
      y: e.y,
      width: e.width,
      height: e.height,
      ...("text" in e ? { text: e.text.slice(0, 2000) } : {}),
      ...("startBinding" in e ? { startBinding: e.startBinding, endBinding: e.endBinding } : {}),
    })),
    diagramSources: board.sources
      .filter((source) => nearby.some((e) => e.customData?.canvasSourceId === source.id))
      .slice(-3)
      .map((source) => ({ ...source, source: source.source.slice(0, 12000) })),
    totalElements: elements.length,
  });
}

export function diagramBlocks(text: string) {
  return Array.from(text.matchAll(/```(mermaid|excalidraw)\s*\n([\s\S]*?)```/g), (m) => ({
    format: m[1] as "mermaid" | "excalidraw",
    source: m[2]!.trim(),
  }));
}
