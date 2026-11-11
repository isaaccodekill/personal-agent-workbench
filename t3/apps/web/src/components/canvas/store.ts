import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveStorage } from "../../lib/storage";
import { applyCanvas, emptyCanvas, parseCanvas, type CanvasDocument } from "./document";

interface CanvasState {
  documents: Record<string, CanvasDocument>;
  history: Record<string, CanvasDocument[]>;
  update: (key: string, candidate: CanvasDocument) => void;
  undo: (key: string) => void;
}

export const useCanvasStore = create<CanvasState>()(
  persist(
    (set) => ({
      documents: {},
      history: {},
      update: (key, candidate) =>
        set((state) => {
          const current = state.documents[key] ?? emptyCanvas;
          const next = applyCanvas(current, candidate);
          return {
            documents: { ...state.documents, [key]: next },
            history: {
              ...state.history,
              [key]: [...(state.history[key] ?? []), current].slice(-30),
            },
          };
        }),
      undo: (key) =>
        set((state) => {
          const history = state.history[key] ?? [];
          const previous = history.at(-1);
          if (!previous) return state;
          return {
            documents: {
              ...state.documents,
              [key]: { ...previous, revision: (state.documents[key]?.revision ?? 0) + 1 },
            },
            history: { ...state.history, [key]: history.slice(0, -1) },
          };
        }),
    }),
    {
      name: "workbench:canvas:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? null : window.localStorage),
      ),
      partialize: (state) => ({ documents: state.documents }),
      merge: (persisted, current) => {
        const documents: Record<string, CanvasDocument> = {};
        if (
          persisted &&
          typeof persisted === "object" &&
          "documents" in persisted &&
          persisted.documents &&
          typeof persisted.documents === "object"
        ) {
          for (const [key, value] of Object.entries(persisted.documents)) {
            try {
              documents[key] = parseCanvas(value);
            } catch {
              /* Ignore an invalid saved document. */
            }
          }
        }
        return { ...current, documents };
      },
    },
  ),
);
