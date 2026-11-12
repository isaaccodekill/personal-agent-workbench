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
import { MessageCircleIcon, PlusIcon, XIcon, BotIcon, ScanIcon } from "lucide-react";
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
  const board = useBoardStore((s) => s.boards[key] ?? emptyBoard);
  const { resolvedTheme } = useTheme();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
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
        viewBackgroundColor: resolvedTheme === "dark" ? "#212121" : "#f7f7f5",
        currentItemFontFamily: 2,
        currentItemRoughness: 0,
        ...canvasViews.get(key),
      },
      scrollToContent: !canvasViews.has(key),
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
  const addDiagram = async (kind: "mermaid" | "excalidraw", value: string) => {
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
      const existing = api.getSceneElements();
      const right = existing.length ? Math.max(...existing.map((e) => e.x + e.width)) + 100 : 0;
      const left = Math.min(...elements.map((e) => e.x));
      const sourceId = randomUUID();
      const shifted = elements.map((e) => ({
        ...e,
        x: e.x - left + right,
        customData: { ...e.customData, canvasSourceId: sourceId },
      }));
      api.addFiles(Object.values(files));
      api.updateScene({
        elements: [...existing, ...shifted],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api.scrollToContent(shifted, { fitToContent: true });
      const saved = useBoardStore.getState().boards[key] ?? emptyBoard;
      useBoardStore.getState().save(key, {
        elements: [...existing, ...shifted],
        files: { ...api.getFiles(), ...files },
        sources: [...saved.sources, { id: sourceId, source: value }].slice(-20),
      });
      setImportOpen(false);
      setNotice("");
    };
    return renderDiagram().finally(() => setRendering(false));
  };
  const pin = board.pins.find((p) => p.id === selectedPin);
  const openPin = (x: number, y: number) => {
    const created: CanvasPin = { id: randomUUID(), x, y, comments: [] };
    if (api)
      useBoardStore
        .getState()
        .save(key, { elements: api.getSceneElements(), files: api.getFiles() });
    useBoardStore.getState().savePin(key, created);
    setSelectedPin(created.id);
    setCommentMode(false);
  };
  const pinX = pin ? (pin.x + viewport.x) * viewport.zoom : 0;
  const pinY = pin ? (pin.y + viewport.y) * viewport.zoom : 0;
  return (
    <div ref={host} className={styles["workbench-canvas"]} aria-label="Diagram canvas">
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={initial}
        theme={resolvedTheme}
        name="Workbench canvas"
        onChange={(elements, state, files) => {
          persistScene(elements, files);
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
      <div className={styles["canvas-tools"]}>
        <button
          aria-label="Fit diagram to view"
          onClick={() => api?.scrollToContent(undefined, { fitToContent: true })}
        >
          <ScanIcon size={18} />
        </button>
        <button aria-label="Add a diagram" onClick={() => setImportOpen(!importOpen)}>
          <PlusIcon size={18} />
        </button>
        <button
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
            left: Math.max(12, Math.min(pinX + 40, size.width - 372)),
            top: Math.max(12, Math.min(pinY - 20, size.height - 430)),
            maxHeight: Math.max(
              0,
              size.height - Math.max(12, Math.min(pinY - 20, size.height - 430)) - 12,
            ),
          }}
        >
          <CanvasComment
            key={pin.id}
            boardKey={key}
            pin={pin}
            parentRef={threadRef}
            onClose={() => setSelectedPin(null)}
            onDiagram={addDiagram}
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
                  disabled={rendering}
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
            disabled={rendering || !source.trim()}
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
      {notice && (
        <div className={styles["canvas-notice"]} role="alert">
          {notice}
          <button aria-label="Dismiss canvas notice" onClick={() => setNotice("")}>
            <XIcon size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
