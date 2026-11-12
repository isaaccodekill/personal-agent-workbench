import { useAtomValue } from "@effect/atom-react";
import { canvasEnvironment } from "../../state/canvas";
import { useCanvasRemote } from "./remote";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { Button } from "../ui/button";
import { openCanvas, useCanvasWorkflow } from "./workflow";

export function CanvasComposerActions({ threadRef }: { threadRef: ScopedThreadRef }) {
  const key = scopedThreadKey(threadRef);
  const canEdit = useAtomValue(canvasEnvironment.create.permissionAtom(threadRef.environmentId));
  const error = useCanvasRemote((s) => s.errors[key]);
  const turn = useCanvasWorkflow((s) => s.turns[key]);
  return (
    <div className="flex flex-wrap items-center gap-1 px-3 pt-2">
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      <Button
        type="button"
        size="xs"
        variant={turn?.illustrate ? "secondary" : "ghost"}
        disabled={!canEdit}
        aria-pressed={turn?.illustrate ?? false}
        onClick={() => useCanvasWorkflow.getState().patch(key, { illustrate: !turn?.illustrate })}
      >
        Illustrate
      </Button>
      <Button type="button" size="xs" variant="ghost" onClick={() => openCanvas(threadRef)}>
        Canvas
      </Button>
      {!!turn?.selection.length && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          aria-label="Remove canvas context"
          onClick={() => useCanvasWorkflow.getState().patch(key, { selection: [] })}
        >
          Canvas · {turn.selection.length} selected · ×
        </Button>
      )}
    </div>
  );
}
