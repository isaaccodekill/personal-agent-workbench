import { useRightPanelStore } from "../../rightPanelStore";
import { resolveCanvasFocus, focusedMermaidSource, type CanvasFocus } from "../canvas/focus";
import { useAtomValue } from "@effect/atom-react";
import { canvasEnvironment } from "../../state/canvas";
import { useAtomCommand } from "../../state/use-atom-command";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useCanvasRemote } from "../canvas/remote";
import { useStableCallback } from "../../hooks/useStableCallback";
import { proposeDiagram, useCanvasWorkflow } from "../canvas/workflow";
import { RenderErrorBoundary } from "../RenderErrorBoundary";
import { MermaidDiagram } from "./MermaidDiagram";
import { Suspense } from "react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  Excalidraw,
  convertToExcalidrawElements,
  getSceneVersion,
  CaptureUpdateAction,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, BinaryFiles, AppState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { observeResize } from "../../lib/observeResize";
import { useEffect, useRef, useState } from "react";
import {
  MessageCircleIcon,
  PlusIcon,
  XIcon,
  BotIcon,
  ScanIcon,
  PencilIcon,
  ArrowLeftIcon,
  Columns2Icon,
  PaletteIcon,
} from "lucide-react";
import type { DraftId } from "../../composerDraftStore";
import { randomUUID } from "../../lib/utils";
import { useTheme } from "../../hooks/useTheme";
import { useThreadVisibleTurnItems } from "../../state/entities";
import { useCanvasStore } from "../canvas/store";
import { parseExcalidraw, renderMermaid } from "../canvas/imports";
import { CanvasComment } from "../canvas/CanvasComment";
import { diagramBlocks, emptyBoard, useBoardStore, type CanvasPin } from "../canvas/board";
import "@excalidraw/excalidraw/index.css";
import styles from "../canvas/canvas.module.css";

// Panel layout changes remount the editor; retain the camera without writing the board on every pan.
const canvasViews = new Map<string, Pick<AppState, "scrollX" | "scrollY" | "zoom">>();

export default function DiagramCanvasPanel({
  threadRef,
}: {
  threadRef: ScopedThreadRef;
  composerTarget: ScopedThreadRef | DraftId;
}) {
  const key = scopedThreadKey(threadRef);
  const canEdit = useAtomValue(canvasEnvironment.save.permissionAtom(threadRef.environmentId));
  const createDiagram = useAtomCommand(canvasEnvironment.create, { reportFailure: false });
  const decideUpdate = useAtomCommand(canvasEnvironment.decide, { reportFailure: false });
  const proposeUpdate = useAtomCommand(canvasEnvironment.propose, { reportFailure: false });
  const remoteSceneVersion = useCanvasRemote((s) => s.sceneVersions[key] ?? 0);
  const workflow = useCanvasWorkflow((s) => s.turns[key]);
  const proposal = workflow?.proposals[0];
  const board = useBoardStore((s) => s.boards[key] ?? emptyBoard);
  const { resolvedTheme } = useTheme();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  // Excalidraw hands over its API before it has loaded initialData, and that load
  // replaces the whole scene. A diagram drawn in between is overwritten, so drawing
  // waits for the first change event, which Excalidraw only emits once loaded.
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [commentMode, setCommentMode] = useState(false);
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [source, setSource] = useState("");
  const [format, setFormat] = useState<"mermaid" | "excalidraw">("mermaid");
  const [notice, setNotice] = useState("");
  const [rendering, setRendering] = useState(false);
  const [viewport, setViewport] = useState(() => {
    const saved = canvasViews.get(key);
    return { x: saved?.scrollX ?? 0, y: saved?.scrollY ?? 0, zoom: saved?.zoom.value ?? 1 };
  });
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 700 });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observe the canvas viewport to keep comment bubbles inside it
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return observeResize(element, ([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ elements: readonly ExcalidrawElement[]; files: BinaryFiles } | null>(
    null,
  );
  const sceneVersion = useRef(-1);
  const lastSelection = useRef("");
  const items = useThreadVisibleTurnItems(threadRef);
  const suggestions = items
    .flatMap(({ item }) =>
      item.type === "assistant_message" && !item.streaming ? diagramBlocks(item.text) : [],
    )
    .slice(-8);
  const [initial] = useState(() => {
    const saved = useBoardStore.getState().boards[key];
    const old = useCanvasStore.getState().documents[key];
    const elements =
      saved?.elements ??
      (old
        ? convertToExcalidrawElements(
            [
              ...old.nodes.map((n) => ({
                type: "rectangle" as const,
                id: n.id,
                x: n.x,
                y: n.y,
                width: 180,
                height: 80,
                label: { text: n.label },
                roughness: 0,
              })),
              ...old.edges.flatMap((e) => {
                const a = old.nodes.find((n) => n.id === e.from),
                  b = old.nodes.find((n) => n.id === e.to);
                return a && b
                  ? [
                      {
                        type: "arrow" as const,
                        x: a.x + 180,
                        y: a.y + 40,
                        points: [
                          [0, 0],
                          [b.x - a.x - 180, b.y - a.y],
                        ] as [number, number][],
                      },
                    ]
                  : [];
              }),
            ],
            { regenerateIds: false },
          )
        : []);
    return {
      elements,
      files: saved?.files ?? {},
      appState: {
        viewBackgroundColor: "#f7f7f5",
        currentItemFontFamily: 2,
        currentItemRoughness: 0,
        ...canvasViews.get(key),
      },
      scrollToContent: !canvasViews.has(key) && !workflow?.revealId,
    };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flush pending scene persistence when the canvas unmounts
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) useBoardStore.getState().save(key, pending.current);
    },
    [key],
  );
  const persistScene = (elements: readonly ExcalidrawElement[], files: BinaryFiles) => {
    const version = getSceneVersion(elements);
    if (version === sceneVersion.current) return;
    sceneVersion.current = version;
    pending.current = { elements, files };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (pending.current) {
        try {
          useBoardStore.getState().save(key, pending.current);
          pending.current = null;
        } catch {
          setNotice(
            "This board is too large for local storage. Export it from the canvas menu to keep a copy.",
          );
        }
      }
    }, 400);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- consume an explicit navigation request once the diagram is present in the external editor
  useEffect(() => {
    if (!api || !workflow?.revealId) return;
    const target = board.elements.filter(
      (e) => !e.isDeleted && e.customData?.canvasSourceId === workflow.revealId,
    );
    if (!target.length) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        api.scrollToContent(target, { fitToContent: true, maxZoom: 1, viewportZoomFactor: 0.75 });
        useCanvasWorkflow.getState().patch(key, { revealId: undefined });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [api, board.elements, key, workflow?.revealId]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- set the light scene background; Excalidraw inverts scene colors itself in dark mode
  useEffect(() => {
    api?.updateScene({
      appState: { viewBackgroundColor: "#f7f7f5" },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [api]);
  const previousSize = useRef<typeof size | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the scene point at the center stable when the external canvas viewport resizes
  useEffect(() => {
    if (!api) return;
    const previous = previousSize.current;
    previousSize.current = size;
    if (!previous || workflow?.revealId) return;
    const state = api.getAppState();
    api.updateScene({
      appState: {
        scrollX: state.scrollX + (size.width - previous.width) / (2 * state.zoom.value),
        scrollY: state.scrollY + (size.height - previous.height) / (2 * state.zoom.value),
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [api, size, workflow?.revealId]);
  const pin = board.pins.find((p) => p.id === selectedPin);
  const focused = pin ? resolveCanvasFocus(board, pin) : null;
  const focusedPreview =
    proposal && focused && focused.diagramId === proposal.targetId
      ? focusedMermaidSource(proposal.source, focused.label)
      : null;
  const focusView = (target: CanvasFocus | null = focused) => {
    if (!api || !target) return;
    const usableHeight = size.width < 640 ? size.height * 0.55 - 100 : size.height - 160;
    const zoom = Math.min(
      1,
      Math.max(0.25, (size.width > 700 ? size.width - 350 : size.width - 40) / (target.width + 80)),
      usableHeight / (target.height + 80),
    );
    api.updateScene({
      appState: {
        zoom: { value: zoom as AppState["zoom"]["value"] },
        scrollX:
          (size.width > 700 ? (size.width - 340) / 2 : size.width / 2) / zoom -
          target.x -
          target.width / 2,
        scrollY:
          (size.width < 640 ? 60 + usableHeight / 2 : size.height / 2) / zoom -
          target.y -
          target.height / 2,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };
  const renderDiagramOnCanvas = async (
    kind: "mermaid" | "excalidraw",
    value: string,
    targetId?: string,
    sourceIdOverride?: string,
  ) => {
    if (!api) throw new Error("Canvas is still loading.");
    if (value.length > 500000) throw new Error("Diagram is too large.");
    setRendering(true);
    const renderDiagram = async () => {
      let elements: readonly ExcalidrawElement[];
      let files: BinaryFiles = {};
      if (kind === "mermaid") {
        const parsed = await renderMermaid(value);
        elements = convertToExcalidrawElements(parsed.elements);
        files = parsed.files ?? {};
      } else {
        const parsed = parseExcalidraw(value);
        elements = parsed.elements;
        files = parsed.files;
      }
      if (!elements.length) throw new Error("This diagram contains no elements.");
      const previous = api.getSceneElements();
      const replaced = targetId
        ? previous.filter((e) => e.customData?.canvasSourceId === targetId)
        : [];
      if (targetId && !replaced.length)
        throw new Error(
          "The original diagram was removed. Dismiss this update and request a new diagram.",
        );
      const existing = previous.filter((e) => !replaced.includes(e));
      const right = replaced.length
        ? Math.min(...replaced.map((e) => e.x))
        : existing.length
          ? Math.max(...existing.map((e) => e.x + e.width)) + 100
          : 0;
      const left = Math.min(...elements.map((e) => e.x));
      const sourceId = sourceIdOverride ?? targetId ?? randomUUID();
      const topOffset = replaced.length
        ? Math.min(...replaced.map((e) => e.y)) - Math.min(...elements.map((e) => e.y))
        : 0;
      const shifted = elements.map((e) => ({
        ...e,
        x: e.x - left + right,
        y: e.y + topOffset,
        customData: { ...e.customData, canvasSourceId: sourceId },
      }));
      api.addFiles(Object.values(files));
      api.updateScene({
        elements: [...existing, ...shifted],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      if (!targetId && !previous.some((e) => !e.isDeleted))
        api.scrollToContent(shifted, { fitToContent: true });
      const saved = useBoardStore.getState().boards[key] ?? emptyBoard;
      const nextBoard = {
        ...saved,
        elements: [...existing, ...shifted],
        files: { ...api.getFiles(), ...files },
        sources: [
          ...saved.sources.filter((s) => s.id !== sourceId),
          { id: sourceId, source: value },
        ],
      };
      nextBoard.pins = saved.pins.map((p) => {
        if (p.focus?.diagramId !== sourceId) return p;
        const before = resolveCanvasFocus(saved, p),
          after = resolveCanvasFocus(nextBoard, p);
        if (!before.elementId || !after.elementId) return p;
        return {
          ...p,
          x: after.x + ((p.x - before.x) / before.width) * after.width,
          y: after.y + ((p.y - before.y) / before.height) * after.height,
          focus: { ...p.focus, elementId: after.elementId },
        };
      });
      useBoardStore.getState().save(key, nextBoard);

      setImportOpen(false);
      setNotice("");
    };
    return renderDiagram().finally(() => setRendering(false));
  };
  const addDiagram = async (kind: "mermaid" | "excalidraw", value: string) => {
    const id = randomUUID();
    if (kind === "mermaid") await renderMermaid(value);
    else parseExcalidraw(value);
    const response = await createDiagram({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId, id, title: "Diagram", format: kind, source: value },
    });
    if (response._tag === "Failure") throw squashAtomCommandFailure(response);
    setImportOpen(false);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restore snapshots delivered by the server into the external Excalidraw editor
  useEffect(() => {
    if (!api || !loaded || !remoteSceneVersion) return;
    const saved = useBoardStore.getState().boards[key];
    if (!saved) return;
    api.addFiles(Object.values(saved.files));
    api.updateScene({ elements: saved.elements, captureUpdate: CaptureUpdateAction.NEVER });
  }, [api, key, loaded, remoteSceneVersion]);
  const dismissProposal = (accepted = false) => {
    if (proposal?.serverProposalId && !accepted)
      void decideUpdate({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, id: proposal.serverProposalId, apply: false },
      }).then((result) => {
        if (result._tag === "Failure") setNotice(String(squashAtomCommandFailure(result)));
      });
    const current = useCanvasWorkflow.getState().turns[key];
    useCanvasWorkflow
      .getState()
      .patch(key, { proposals: current?.proposals.filter((p) => p.id !== proposal?.id) ?? [] });
  };
  const applyProposal = useStableCallback(async () => {
    if (!proposal || rendering) return;
    const apply = async () => {
      if (proposal.serverDiagramId) {
        await renderDiagramOnCanvas(
          proposal.format,
          proposal.source,
          proposal.targetId,
          proposal.serverDiagramId,
        );
      } else if (proposal.serverProposalId) {
        if (proposal.format === "mermaid") await renderMermaid(proposal.source);
        else parseExcalidraw(proposal.source);
        const response = await decideUpdate({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId, id: proposal.serverProposalId, apply: true },
        });
        if (response._tag === "Failure") throw squashAtomCommandFailure(response);
      } else if (proposal.targetId) {
        if (proposal.format === "mermaid") await renderMermaid(proposal.source);
        else parseExcalidraw(proposal.source);
        const diagram = useCanvasRemote
          .getState()
          .documents[key]?.diagrams.find((d) => d.id === proposal.targetId);
        if (!diagram)
          throw new Error(
            "This older diagram is not shared yet. Reimport it before requesting an update.",
          );
        const proposed = await proposeUpdate({
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            id: proposal.id,
            diagramId: diagram.id,
            baseRevision: proposal.baseRevision ?? diagram.revision,
            format: proposal.format,
            source: proposal.source,
          },
        });
        if (proposed._tag === "Failure") throw squashAtomCommandFailure(proposed);
        const accepted = await decideUpdate({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId, id: proposal.id, apply: true },
        });
        if (accepted._tag === "Failure") throw squashAtomCommandFailure(accepted);
      } else await addDiagram(proposal.format, proposal.source);
      dismissProposal(true);
    };
    await apply().catch((error: unknown) =>
      setNotice(error instanceof Error ? error.message : "Could not render diagram."),
    );
  });
  const attempted = useRef(new Set<string>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- apply new diagram requests delivered by conversation events once the external editor is ready
  useEffect(() => {
    if (
      !api ||
      !loaded ||
      !proposal ||
      (proposal.targetId && !proposal.serverDiagramId) ||
      attempted.current.has(proposal.id)
    )
      return;
    attempted.current.add(proposal.id);
    void applyProposal();
  }, [api, loaded, proposal, applyProposal]);
  const openPin = (x: number, y: number) => {
    const created: CanvasPin = { id: randomUUID(), x, y, comments: [] };
    if (api)
      useBoardStore
        .getState()
        .save(key, { elements: api.getSceneElements(), files: api.getFiles() });
    const target = resolveCanvasFocus(useBoardStore.getState().boards[key] ?? emptyBoard, created);
    if (target.elementId)
      created.focus = {
        elementId: target.elementId,
        diagramId: target.diagramId,
        label: target.label,
      };
    useBoardStore.getState().savePin(key, created);
    setSelectedPin(created.id);
    setCommentMode(false);
  };
  const pinX = pin ? (pin.x + viewport.x) * viewport.zoom : 0;
  const pinY = pin ? (pin.y + viewport.y) * viewport.zoom : 0;
  return (
    <div
      ref={host}
      className={styles["workbench-canvas"]}
      data-editing={editing}
      aria-label="Diagram canvas"
    >
      <Excalidraw
        viewModeEnabled={!canEdit || !editing}
        excalidrawAPI={setApi}
        initialData={initial}
        theme={resolvedTheme}
        name="Workbench canvas"
        onChange={(elements, state, files) => {
          if (!loaded) setLoaded(true);
          persistScene(elements, files);
          const selection = Object.keys(state.selectedElementIds).filter(
            (id) => state.selectedElementIds[id],
          );
          if (selection.join(",") !== lastSelection.current) {
            lastSelection.current = selection.join(",");
            useCanvasWorkflow.getState().patch(key, { selection });
          }
          canvasViews.set(key, {
            scrollX: state.scrollX,
            scrollY: state.scrollY,
            zoom: state.zoom,
          });
          setViewport((previous) =>
            previous.x === state.scrollX &&
            previous.y === state.scrollY &&
            previous.zoom === state.zoom.value
              ? previous
              : { x: state.scrollX, y: state.scrollY, zoom: state.zoom.value },
          );
        }}
        UIOptions={{
          canvasActions: {
            export: { saveFileToDisk: true },
            loadScene: true,
            saveToActiveFile: false,
            toggleTheme: false,
          },
        }}
      />
      <div className={styles["canvas-navigation"]}>
        <button onClick={() => useRightPanelStore.getState().close(threadRef)}>
          <ArrowLeftIcon size={16} /> Back to conversation
        </button>
        <button
          aria-label="Use split view"
          onClick={() => useRightPanelStore.getState().setMaximized(threadRef, false)}
        >
          <Columns2Icon size={16} /> Split view
        </button>
      </div>
      <div className={styles["canvas-tools"]}>
        <button
          aria-label="Edit drawing"
          aria-pressed={editing}
          disabled={!canEdit}
          onClick={() => setEditing(!editing)}
        >
          <PencilIcon size={18} />
        </button>
        <button
          aria-label="Fit diagram to view"
          onClick={() => api?.scrollToContent(undefined, { fitToContent: true })}
        >
          <ScanIcon size={18} />
        </button>
        <button
          disabled={!canEdit}
          aria-label="Add a diagram"
          onClick={() => setImportOpen(!importOpen)}
        >
          <PlusIcon size={18} />
        </button>
        <button
          disabled={!canEdit}
          aria-label="Comment anywhere"
          aria-pressed={commentMode}
          onClick={() => {
            setCommentMode(!commentMode);
            setSelectedPin(null);
          }}
        >
          <MessageCircleIcon size={18} />
        </button>
        <button
          disabled={!canEdit}
          aria-label="Ask agent about the canvas"
          onClick={() =>
            openPin(
              size.width / 2 / viewport.zoom - viewport.x,
              size.height / 2 / viewport.zoom - viewport.y,
            )
          }
        >
          <BotIcon size={18} />
        </button>
        <button
          aria-label="Restyle Mermaid diagrams"
          disabled={!canEdit || rendering}
          onClick={() => {
            const restyle = async () => {
              for (const source of board.sources) {
                if (!source.source.trimStart().startsWith("{"))
                  await renderDiagramOnCanvas("mermaid", source.source, source.id);
              }
            };
            void restyle().catch((error: unknown) =>
              setNotice(error instanceof Error ? error.message : "Could not restyle diagrams."),
            );
          }}
        >
          <PaletteIcon size={18} />
        </button>
      </div>
      {commentMode && (
        <button
          className={styles["canvas-pin-layer"]}
          aria-label="Place comment pin"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Escape") setCommentMode(false);
          }}
          onClick={(e) => {
            const box = host.current!.getBoundingClientRect();
            openPin(
              (e.clientX - box.left) / viewport.zoom - viewport.x,
              (e.clientY - box.top) / viewport.zoom - viewport.y,
            );
          }}
        >
          <span>Click anywhere to start a conversation · Esc to cancel</span>
        </button>
      )}
      {focused && (
        <div
          className={styles["canvas-focus-highlight"]}
          aria-label={`Focused area: ${focused.label}`}
          style={{
            left: (focused.x + viewport.x) * viewport.zoom - 8,
            top: (focused.y + viewport.y) * viewport.zoom - 8,
            width: focused.width * viewport.zoom + 16,
            height: focused.height * viewport.zoom + 16,
          }}
        >
          <span>{focused.label}</span>
        </div>
      )}
      {board.pins.map((p, index) => (
        <button
          key={p.id}
          className={`${styles["canvas-pin"]} ${selectedPin === p.id ? styles["canvas-pin-active"] : ""}`}
          style={{
            left: (p.x + viewport.x) * viewport.zoom,
            top: (p.y + viewport.y) * viewport.zoom,
          }}
          aria-label={`Open comment ${index + 1}`}
          onClick={() => setSelectedPin(selectedPin === p.id ? null : p.id)}
        >
          {index + 1}
        </button>
      ))}
      {pin && (
        <div
          className={styles["canvas-comment-position"]}
          style={{
            left:
              size.width < 640
                ? 12
                : Math.max(
                    12,
                    Math.min(pinX + 340 > size.width ? pinX - 332 : pinX + 40, size.width - 332),
                  ),
            top:
              size.width < 640 ? undefined : Math.max(54, Math.min(pinY - 20, size.height - 460)),
            bottom: size.width < 640 ? 64 : undefined,
            maxHeight: Math.max(
              0,
              size.width < 640
                ? size.height * 0.45
                : size.height - Math.max(54, Math.min(pinY - 20, size.height - 460)) - 64,
            ),
          }}
        >
          <CanvasComment
            key={pin.id}
            boardKey={key}
            pin={pin}
            parentRef={threadRef}
            onClose={() => setSelectedPin(null)}
            onFocus={() => focusView()}
            onReview={(id) => {
              const state = useCanvasWorkflow.getState();
              const proposals = state.turns[key]?.proposals ?? [];
              state.patch(key, {
                proposals: [
                  ...proposals.filter((p) => p.id === id),
                  ...proposals.filter((p) => p.id !== id),
                ],
              });
            }}
            onDiagram={async (kind, value) => {
              const closest = [...board.elements]
                .filter((e) => !e.isDeleted && e.customData?.canvasSourceId)
                .sort(
                  (a, b) =>
                    Math.hypot(a.x - pin.x, a.y - pin.y) - Math.hypot(b.x - pin.x, b.y - pin.y),
                )[0];
              proposeDiagram(
                threadRef,
                kind,
                value,
                closest?.customData?.canvasSourceId as string | undefined,
              );
              setSelectedPin(null);
            }}
          />
        </div>
      )}
      {importOpen && (
        <section className={styles["canvas-import"]} aria-label="Add diagram">
          <header>
            <strong>Add a diagram</strong>
            <button aria-label="Close diagram import" onClick={() => setImportOpen(false)}>
              <XIcon size={18} />
            </button>
          </header>
          {suggestions.length > 0 && (
            <div className={styles["canvas-suggestions"]}>
              {suggestions.map((s, i) => (
                <button
                  key={s.source}
                  disabled={!canEdit || rendering}
                  onClick={() =>
                    void addDiagram(s.format, s.source).catch((e: unknown) =>
                      setNotice(e instanceof Error ? e.message : "Could not render diagram."),
                    )
                  }
                >
                  Agent diagram {i + 1} · {s.format}
                </button>
              ))}
            </div>
          )}
          <p>Paste Mermaid, including UML class and sequence diagrams, or an Excalidraw scene.</p>
          <select
            aria-label="Diagram format"
            value={format}
            onChange={(e) => setFormat(e.target.value as typeof format)}
          >
            <option value="mermaid">Mermaid / UML</option>
            <option value="excalidraw">Excalidraw</option>
          </select>
          <textarea
            aria-label="Diagram source"
            placeholder={"flowchart LR\n  Idea --> Agent --> Canvas"}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <button
            className={styles["canvas-apply"]}
            disabled={!canEdit || rendering || !source.trim()}
            onClick={() =>
              void addDiagram(format, source).catch((e: unknown) =>
                setNotice(e instanceof Error ? e.message : "Could not render diagram."),
              )
            }
          >
            {rendering ? "Rendering…" : "Add to canvas"}
          </button>
        </section>
      )}
      {proposal?.targetId && !proposal.serverDiagramId && (
        <section className={styles["canvas-import"]} aria-label="Review diagram update">
          <header>
            <strong>
              {focusedPreview ? `Update ${focused?.label}` : "Proposed diagram update"}
            </strong>
            <button aria-label="Dismiss diagram update" onClick={() => dismissProposal()}>
              <XIcon size={18} />
            </button>
          </header>
          <p>
            Review this revision. Your comment pins stay on the board. You can undo an applied
            change.
          </p>
          <div className={styles["canvas-proposal-preview"]}>
            {proposal.format === "mermaid" ? (
              <RenderErrorBoundary
                resetKeys={[proposal.source]}
                fallback={
                  <p>This diagram could not be previewed. Ask the agent to correct its source.</p>
                }
              >
                <Suspense fallback={<p>Rendering preview…</p>}>
                  <MermaidDiagram source={focusedPreview ?? proposal.source} onExpand={() => {}} />
                </Suspense>
              </RenderErrorBoundary>
            ) : (
              <pre>{proposal.source}</pre>
            )}
          </div>
          <button
            className={styles["canvas-apply"]}
            disabled={!canEdit || rendering}
            onClick={() => void applyProposal()}
          >
            Apply update
          </button>
          <button
            className={styles["canvas-apply"]}
            disabled={!canEdit || rendering}
            onClick={() => dismissProposal()}
          >
            Dismiss
          </button>
        </section>
      )}
      {notice && (
        <div className={styles["canvas-notice"]} role="alert">
          {notice}
          {proposal && <button onClick={() => void applyProposal()}>Retry diagram</button>}
          <button aria-label="Dismiss canvas notice" onClick={() => setNotice("")}>
            <XIcon size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
