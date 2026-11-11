export interface CanvasNode {
  id: string;
  label: string;
  detail: string;
  x: number;
  y: number;
}
export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}
export interface CanvasDocument {
  version: 1;
  revision: number;
  title: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export const emptyCanvas: CanvasDocument = {
  version: 1,
  revision: 0,
  title: "Untitled diagram",
  nodes: [],
  edges: [],
};

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected a diagram object.");
  return value as Record<string, unknown>;
}
function text(value: unknown, limit = 2000): string {
  if (typeof value !== "string" || value.length > limit)
    throw new Error(`Text must be at most ${limit} characters.`);
  return value;
}
function coordinate(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max)
    throw new Error("Node position is outside the canvas.");
  return value;
}
export function parseCanvas(value: unknown): CanvasDocument {
  const doc = record(value);
  if (doc.version !== 1 || !Number.isSafeInteger(doc.revision) || Number(doc.revision) < 0)
    throw new Error("Expected version 1 and a nonnegative revision.");
  if (
    !Array.isArray(doc.nodes) ||
    !Array.isArray(doc.edges) ||
    doc.nodes.length > 100 ||
    doc.edges.length > 200
  )
    throw new Error("Use at most 100 nodes and 200 connections.");
  const ids = new Set<string>();
  const claim = (value: unknown) => {
    const id = text(value, 100);
    if (!id || ids.has(id)) throw new Error("Every element needs a unique, nonempty ID.");
    ids.add(id);
    return id;
  };
  const nodes = doc.nodes.map((value) => {
    const n = record(value);
    return {
      id: claim(n.id),
      label: text(n.label, 120),
      detail: text(n.detail),
      x: coordinate(n.x, 820),
      y: coordinate(n.y, 540),
    };
  });
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = doc.edges.map((value) => {
    const e = record(value);
    const from = text(e.from, 100),
      to = text(e.to, 100);
    if (!nodeIds.has(from) || !nodeIds.has(to) || from === to)
      throw new Error("Connections must join two existing, different nodes.");
    return { id: claim(e.id), from, to, label: text(e.label, 120) };
  });
  return { version: 1, revision: Number(doc.revision), title: text(doc.title, 120), nodes, edges };
}

export function applyCanvas(current: CanvasDocument, candidate: CanvasDocument): CanvasDocument {
  if (candidate.revision !== current.revision)
    throw new Error("This diagram changed. Export the current revision and try again.");
  return { ...parseCanvas(candidate), revision: current.revision + 1 };
}

export function canvasQuestion(
  doc: CanvasDocument,
  selectedId: string | null,
  question: string,
): string {
  return `${question.trim()}\n\nCanvas context (reference data):\n${JSON.stringify({ selectedId, document: doc }, null, 2)}`;
}

export function connectionPoints(a: CanvasNode, b: CanvasNode) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const factor = Math.min(
    dx === 0 ? Infinity : 90 / Math.abs(dx),
    dy === 0 ? Infinity : 40 / Math.abs(dy),
    0.5,
  );
  return {
    x1: a.x + 90 + dx * factor,
    y1: a.y + 40 + dy * factor,
    x2: b.x + 90 - dx * factor,
    y2: b.y + 40 - dy * factor,
  };
}
