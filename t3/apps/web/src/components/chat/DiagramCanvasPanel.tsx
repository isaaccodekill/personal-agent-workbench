import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useRef, useState } from "react";
import { PlusIcon, Undo2Icon, MessageSquareIcon } from "lucide-react";
import { useComposerDraftStore, type DraftId } from "../../composerDraftStore";
import { randomUUID } from "../../lib/utils";
import { Button } from "../ui/button";
import {
  canvasQuestion,
  connectionPoints,
  emptyCanvas,
  parseCanvas,
  type CanvasDocument,
} from "../canvas/document";
import { useCanvasStore } from "../canvas/store";

export default function DiagramCanvasPanel({
  threadRef,
  composerTarget,
}: {
  threadRef: ScopedThreadRef;
  composerTarget: ScopedThreadRef | DraftId;
}) {
  const key = scopedThreadKey(threadRef);
  const doc = useCanvasStore((s) => s.documents[key] ?? emptyCanvas);
  const canUndo = useCanvasStore((s) => (s.history[key]?.length ?? 0) > 0);
  const dragOrigin = useRef<{
    id: string;
    x: number;
    y: number;
    clientX: number;
    clientY: number;
    scale: number;
  } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const displayedNodes = doc.nodes.map((n) =>
    drag?.id === n.id ? { ...n, x: drag.x, y: drag.y } : n,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [json, setJson] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [connectTo, setConnectTo] = useState("");
  const node = doc.nodes.find((n) => n.id === selected);
  const edge = doc.edges.find((e) => e.id === selected);
  const update = (candidate: CanvasDocument) => {
    try {
      useCanvasStore.getState().update(key, candidate);
      setNotice("");
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update diagram.");
      return false;
    }
  };
  const ask = (prompt: string) => {
    const drafts = useComposerDraftStore.getState();
    const existing = drafts.getComposerDraft(composerTarget)?.prompt ?? "";
    drafts.setPrompt(
      composerTarget,
      [existing, canvasQuestion(doc, node || edge ? selected : null, prompt)]
        .filter(Boolean)
        .join("\n\n"),
    );
    setNotice("Added to your chat draft. Review it and send when ready.");
    setQuestion("");
  };
  const fieldClass =
    "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  return (
    <section
      className="workbench-enter flex h-full min-h-0 flex-col bg-background"
      aria-label="Diagram canvas"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium">{doc.title}</h2>
          <p className="text-xs text-muted-foreground">
            Revision {doc.revision} · Saved on this device
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Undo canvas change"
          disabled={!canUndo}
          onClick={() => useCanvasStore.getState().undo(key)}
        >
          <Undo2Icon />
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={doc.nodes.length >= 100}
          onClick={() => {
            const id = randomUUID();
            if (
              update({
                ...doc,
                nodes: [
                  ...doc.nodes,
                  {
                    id,
                    label: `Idea ${doc.nodes.length + 1}`,
                    detail: "",
                    x: 40 + (doc.nodes.length % 4) * 230,
                    y: 40 + (Math.floor(doc.nodes.length / 4) % 5) * 110,
                  },
                ],
              })
            )
              setSelected(id);
          }}
        >
          <PlusIcon />
          Node
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setJson(json === null ? JSON.stringify(doc, null, 2) : null)}
        >
          Diagram JSON
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto scrollbar-gutter-both p-3">
        {doc.nodes.length === 0 ? (
          <div className="mx-auto max-w-sm py-10 text-center">
            <h3 className="text-lg font-medium">Make an idea visible</h3>
            <p className="my-3 text-sm text-muted-foreground">
              Add your first node, or ask the agent to draft a diagram. Select any node or
              connection to discuss it.
            </p>
            <Button
              variant="secondary"
              onClick={() =>
                ask(
                  "Create a diagram for our current discussion. Return only a JSON document using this canvas schema: version 1, the current revision, title, nodes [{id,label,detail,x,y}], edges [{id,from,to,label}]. Use unique IDs; x from 0 to 820 and y from 0 to 540. Keep existing IDs when revising. I will apply it through Diagram JSON.",
                )
              }
            >
              Draft with agent
            </Button>
          </div>
        ) : null}
        <svg
          viewBox="0 0 1000 640"
          className="min-w-[520px] w-full rounded-xl border border-border bg-muted/20"
          aria-label="Editable diagram"
        >
          <defs>
            <marker
              id={`arrow-${threadRef.threadId}`}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M0,0 L8,4 L0,8" fill="currentColor" />
            </marker>
          </defs>
          {doc.edges.map((e) => {
            const a = displayedNodes.find((n) => n.id === e.from),
              b = displayedNodes.find((n) => n.id === e.to);
            if (!a || !b) return null;
            const points = connectionPoints(a, b);
            return (
              <g
                key={e.id}
                role="button"
                tabIndex={0}
                aria-label={`Connection: ${e.label || `${a.label} to ${b.label}`}`}
                aria-pressed={selected === e.id}
                className="cursor-pointer text-muted-foreground outline-none focus:text-primary"
                onClick={() => setSelected(e.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelected(e.id);
                  }
                }}
              >
                <line {...points} stroke="transparent" strokeWidth="18" />
                <line
                  {...points}
                  stroke={selected === e.id ? "var(--primary)" : "currentColor"}
                  strokeWidth="2"
                  markerEnd={`url(#arrow-${threadRef.threadId})`}
                />
                <text
                  x={(a.x + b.x) / 2 + 90}
                  y={(a.y + b.y) / 2 + 30}
                  fill="currentColor"
                  fontSize="13"
                  textAnchor="middle"
                >
                  {e.label}
                </text>
              </g>
            );
          })}
          {displayedNodes.map((n) => (
            <g
              key={n.id}
              role="button"
              tabIndex={0}
              aria-label={`Node: ${n.label}`}
              aria-pressed={selected === n.id}
              className="touch-none cursor-grab outline-none focus:text-primary active:cursor-grabbing"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                const svg = event.currentTarget.ownerSVGElement;
                if (!svg) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                dragOrigin.current = {
                  id: n.id,
                  x: n.x,
                  y: n.y,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  scale: 1000 / svg.getBoundingClientRect().width,
                };
                setSelected(n.id);
              }}
              onPointerMove={(event) => {
                const origin = dragOrigin.current;
                if (!origin || origin.id !== n.id) return;
                setDrag({
                  id: n.id,
                  x: Math.max(
                    0,
                    Math.min(820, origin.x + (event.clientX - origin.clientX) * origin.scale),
                  ),
                  y: Math.max(
                    0,
                    Math.min(540, origin.y + (event.clientY - origin.clientY) * origin.scale),
                  ),
                });
              }}
              onPointerUp={() => {
                if (drag && dragOrigin.current)
                  update({
                    ...doc,
                    nodes: doc.nodes.map((v) =>
                      v.id === drag.id ? { ...v, x: drag.x, y: drag.y } : v,
                    ),
                  });
                dragOrigin.current = null;
                setDrag(null);
              }}
              onPointerCancel={() => {
                dragOrigin.current = null;
                setDrag(null);
              }}
              onClick={() => setSelected(n.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setSelected(n.id);
                }
                const delta = (
                  {
                    ArrowLeft: [-10, 0],
                    ArrowRight: [10, 0],
                    ArrowUp: [0, -10],
                    ArrowDown: [0, 10],
                  } as Record<string, number[]>
                )[event.key];
                if (delta) {
                  event.preventDefault();
                  update({
                    ...doc,
                    nodes: doc.nodes.map((v) =>
                      v.id === n.id
                        ? {
                            ...v,
                            x: Math.max(0, Math.min(820, v.x + delta[0]!)),
                            y: Math.max(0, Math.min(540, v.y + delta[1]!)),
                          }
                        : v,
                    ),
                  });
                }
              }}
            >
              <rect
                x={n.x}
                y={n.y}
                width="180"
                height="80"
                rx="14"
                fill="var(--card)"
                stroke={selected === n.id ? "var(--primary)" : "currentColor"}
                strokeWidth={selected === n.id ? 2 : 0.5}
              />
              <foreignObject x={n.x + 12} y={n.y + 12} width="156" height="56">
                <div className="line-clamp-3 text-center text-sm text-foreground">{n.label}</div>
              </foreignObject>
            </g>
          ))}
        </svg>
        {node || edge ? (
          <div
            className="mt-3 space-y-3 rounded-xl border border-border p-3"
            key={`${selected}:${doc.revision}`}
          >
            <label className="block text-xs text-muted-foreground">
              Selected {node ? "node" : "connection"}
              <input
                className={`${fieldClass} mt-1`}
                aria-label="Element label"
                defaultValue={node?.label ?? edge?.label}
                maxLength={120}
                onBlur={(event) => {
                  const label = event.target.value;
                  if (label === (node?.label ?? edge?.label)) return;
                  update({
                    ...doc,
                    nodes: doc.nodes.map((n) => (n.id === selected ? { ...n, label } : n)),
                    edges: doc.edges.map((e) => (e.id === selected ? { ...e, label } : e)),
                  });
                }}
              />
            </label>
            {node ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Drag a node, or focus it and use arrow keys to move it.
                </p>
                <label className="block text-xs text-muted-foreground">
                  Notes
                  <textarea
                    className={`${fieldClass} mt-1`}
                    defaultValue={node.detail}
                    maxLength={2000}
                    onBlur={(event) => {
                      if (node.detail !== event.target.value)
                        update({
                          ...doc,
                          nodes: doc.nodes.map((n) =>
                            n.id === selected ? { ...n, detail: event.target.value } : n,
                          ),
                        });
                    }}
                  />
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Connect to node"
                    className={fieldClass}
                    value={connectTo}
                    onChange={(event) => setConnectTo(event.target.value)}
                  >
                    <option value="">Connect to…</option>
                    {doc.nodes
                      .filter((n) => n.id !== selected)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                  </select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      !doc.nodes.some((n) => n.id === connectTo && n.id !== selected) ||
                      doc.edges.length >= 200
                    }
                    onClick={() =>
                      update({
                        ...doc,
                        edges: [
                          ...doc.edges,
                          { id: randomUUID(), from: node.id, to: connectTo, label: "" },
                        ],
                      })
                    }
                  >
                    Connect
                  </Button>
                </div>
              </>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                update({
                  ...doc,
                  nodes: doc.nodes.filter((n) => n.id !== selected),
                  edges: doc.edges.filter(
                    (e) => e.id !== selected && e.from !== selected && e.to !== selected,
                  ),
                });
                setSelected(null);
              }}
            >
              Remove selected
            </Button>
          </div>
        ) : null}
        {json !== null ? (
          <div className="mt-3 space-y-2">
            <label className="block text-xs text-muted-foreground">
              Copy this document, or paste the agent's revised JSON.
              <textarea
                aria-label="Diagram JSON"
                className={`${fieldClass} mt-1 min-h-48 font-mono text-xs`}
                value={json}
                onChange={(event) => setJson(event.target.value)}
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (json.length > 500_000) {
                  setNotice("Diagram is too large.");
                  return;
                }
                try {
                  if (update(parseCanvas(JSON.parse(json)))) {
                    setJson(null);
                    setSelected(null);
                  }
                } catch (error) {
                  setNotice(error instanceof Error ? error.message : "Invalid diagram JSON.");
                }
              }}
            >
              Apply diagram
            </Button>
          </div>
        ) : null}
      </div>
      <footer className="space-y-2 border-t border-border p-3">
        <p className="text-xs text-muted-foreground">
          {node
            ? `Discussing “${node.label}”`
            : edge
              ? "Discussing selected connection"
              : "Discussing the whole diagram"}
        </p>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (question.trim()) ask(question);
          }}
        >
          <input
            aria-label="Ask about canvas selection"
            className={fieldClass}
            placeholder="Explain this, or suggest an improvement…"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <Button
            type="submit"
            variant="secondary"
            size="icon"
            aria-label="Add canvas question to chat"
            disabled={!question.trim()}
          >
            <MessageSquareIcon />
          </Button>
        </form>
        <p role="status" className="text-xs text-muted-foreground">
          {notice}
        </p>
      </footer>
    </section>
  );
}
