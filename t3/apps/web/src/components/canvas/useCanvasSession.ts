import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useContext, useEffect, useRef } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { canvasEnvironment } from "../../state/canvas";
import { useBoardStore, emptyBoard, type CanvasBoard } from "./board";
import { canvasSyncError, useCanvasRemote } from "./remote";
import { openCanvas, useCanvasWorkflow, type CanvasProposal } from "./workflow";

function decodeScene(source: string) {
  const scene = JSON.parse(source) as Pick<CanvasBoard, "elements" | "files" | "sources">;
  if (!Array.isArray(scene.elements) || !Array.isArray(scene.sources) || !scene.files)
    throw new Error("Invalid saved canvas scene.");
  return scene;
}

export function useCanvasSession(threadRef: ScopedThreadRef) {
  const key = scopedThreadKey(threadRef);
  const registry = useContext(RegistryContext);
  const result = useAtomValue(
    canvasEnvironment.events({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
  );
  const canEdit = useAtomValue(canvasEnvironment.save.permissionAtom(threadRef.environmentId));
  const restoring = useRef(false);
  const lastScene = useRef<string | null>(null);
  const sentScene = useRef<string | null>(null);
  const migrated = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register older local diagrams with the shared canvas service once it is connected
  useEffect(() => {
    if (!canEdit || !AsyncResult.isSuccess(result) || migrated.current) return;
    migrated.current = true;
    if (result.value.diagrams.length || result.value.scene) return;
    const sources = useBoardStore.getState().boards[key]?.sources ?? [];
    const migrate = async () => {
      for (const source of sources) {
        const response = await runAtomCommand(
          registry,
          canvasEnvironment.create,
          {
            environmentId: threadRef.environmentId,
            input: {
              threadId: threadRef.threadId,
              id: source.id,
              title: "Imported diagram",
              source: source.source,
              format: source.source.trimStart().startsWith("{") ? "excalidraw" : "mermaid",
            },
          },
          { reportFailure: false },
        );
        if (response._tag === "Failure") {
          canvasSyncError(key, String(squashAtomCommandFailure(response)));
          return;
        }
      }
    };
    void migrate();
  }, [canEdit, key, registry, result, threadRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconcile authoritative server canvas updates into the drawing editor's local cache
  useEffect(() => {
    if (!AsyncResult.isSuccess(result)) return;
    const document = result.value;
    const cached = useCanvasRemote.getState().documents[key];
    if (cached && document.revision < cached.revision) return;
    useCanvasRemote.setState((s) => ({ documents: { ...s.documents, [key]: document } }));
    restoring.current = true;
    try {
      if (
        document.scene &&
        document.scene !== lastScene.current &&
        document.scene !== sentScene.current
      ) {
        const restored = decodeScene(document.scene);
        useBoardStore.getState().save(key, {
          ...restored,
          pins: document.pins.map((p) => ({ ...p, comments: p.comments.map((c) => ({ ...c })) })),
        });
        useCanvasRemote.setState((s) => ({
          sceneVersions: { ...s.sceneVersions, [key]: (s.sceneVersions[key] ?? 0) + 1 },
        }));
      } else if (document.pins.length) {
        const local = useBoardStore.getState().boards[key] ?? emptyBoard;
        const pins = new Map(local.pins.map((p) => [p.id, p]));
        for (const p of document.pins) {
          const previous = pins.get(p.id);
          pins.set(p.id, {
            ...p,
            ...(previous?.threadId ? { threadId: previous.threadId } : {}),
            comments: [
              ...new Map(
                [...(previous?.comments ?? []), ...p.comments].map((c) => [c.id, c]),
              ).values(),
            ],
          });
        }
        useBoardStore.getState().save(key, { pins: [...pins.values()] });
      }
      lastScene.current = document.scene;
      const board = useBoardStore.getState().boards[key] ?? emptyBoard;
      const workflow = useCanvasWorkflow.getState();
      const current = workflow.turns[key]?.proposals ?? [];
      const proposals: CanvasProposal[] = current.filter(
        (p) => !p.serverProposalId && !p.serverDiagramId,
      );
      for (const diagram of document.diagrams) {
        const rendered = board.sources.find((s) => s.id === diagram.id);
        if (rendered?.source === diagram.source) continue;
        proposals.push({
          id: `server:${diagram.id}:${diagram.revision}`,
          format: diagram.format,
          source: diagram.source,
          serverDiagramId: diagram.id,
          serverRevision: diagram.revision,
          ...(rendered ? { targetId: diagram.id } : {}),
        });
      }
      for (const update of document.updates)
        proposals.push({
          id: update.id,
          format: update.format,
          source: update.source,
          targetId: update.diagramId,
          serverProposalId: update.id,
        });
      if (JSON.stringify(current) !== JSON.stringify(proposals)) {
        workflow.patch(key, { proposals });
        if (proposals.length) openCanvas(threadRef);
      }
    } catch (error) {
      canvasSyncError(key, error instanceof Error ? error.message : "Could not load the canvas.");
    }
    restoring.current = false;
  }, [key, result, threadRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist editor snapshots to the server after local drawing/comment changes
  useEffect(() => {
    if (!canEdit) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let saving = false;
    let queued: { board: CanvasBoard; baseScene: string } | undefined;
    const flush = async () => {
      if (saving || !queued) return;
      const document = useCanvasRemote.getState().documents[key];
      if (!document) return;
      const { board, baseScene } = queued;
      queued = undefined;
      if (document.scene !== baseScene && document.scene !== sentScene.current) {
        canvasSyncError(key, "The canvas changed elsewhere. Reload before making further edits.");
        return;
      }
      const scene = JSON.stringify({
        elements: board.elements,
        files: board.files,
        sources: board.sources,
      });
      if (scene === document.scene && JSON.stringify(board.pins) === JSON.stringify(document.pins))
        return;
      saving = true;
      sentScene.current = scene;
      const response = await runAtomCommand(
        registry,
        canvasEnvironment.save,
        {
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            baseRevision: document.revision,
            scene,
            pins: board.pins,
          },
        },
        { reportFailure: false },
      );
      if (response._tag === "Failure") {
        sentScene.current = null;
        canvasSyncError(key, String(squashAtomCommandFailure(response)));
      } else {
        useCanvasRemote.setState((s) => ({
          documents: {
            ...s.documents,
            [key]:
              (s.documents[key]?.revision ?? -1) > response.value.revision
                ? s.documents[key]!
                : response.value,
          },
        }));
        canvasSyncError(key, "");
      }
      saving = false;
      if (queued) void flush();
    };
    const unsubscribe = useBoardStore.subscribe((state, previous) => {
      if (restoring.current || state.boards[key] === previous.boards[key]) return;
      const board = state.boards[key];
      const document = useCanvasRemote.getState().documents[key];
      if (!board || !document) return;
      queued = { board, baseScene: queued?.baseScene ?? document.scene };
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), 500);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
      void flush();
    };
  }, [canEdit, key, registry, threadRef]);
}
