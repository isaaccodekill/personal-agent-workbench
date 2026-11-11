import { describe, expect, it } from "vite-plus/test";
import {
  applyCanvas,
  canvasQuestion,
  connectionPoints,
  emptyCanvas,
  parseCanvas,
} from "./document";

const diagram = () => ({
  ...emptyCanvas,
  nodes: [
    { id: "a", label: "Client", detail: "", x: 20, y: 20 },
    { id: "b", label: "Agent", detail: "", x: 300, y: 20 },
  ],
  edges: [{ id: "ab", from: "a", to: "b", label: "Request" }],
});

describe("canvas documents", () => {
  it("rejects invalid references, duplicate identities, and out-of-bounds positions", () => {
    expect(parseCanvas(diagram()).edges[0]?.to).toBe("b");
    expect(() =>
      parseCanvas({ ...diagram(), edges: [{ id: "x", from: "a", to: "missing", label: "" }] }),
    ).toThrow("existing");
    expect(() =>
      parseCanvas({ ...diagram(), nodes: [diagram().nodes[0], diagram().nodes[0]] }),
    ).toThrow("unique");
    expect(() =>
      parseCanvas({ ...diagram(), nodes: [{ ...diagram().nodes[0], x: Infinity }] }),
    ).toThrow("position");
    expect(() => parseCanvas({ ...diagram(), version: 2 })).toThrow("version");
  });
  it("rejects stale agent edits without changing the current document", () => {
    const current = applyCanvas(emptyCanvas, diagram());
    expect(current.revision).toBe(1);
    expect(() => applyCanvas(current, diagram())).toThrow("changed");
    expect(current.nodes).toHaveLength(2);
  });
  it("includes the selected connection and full revision context in a question", () => {
    const prompt = canvasQuestion(diagram(), "ab", "Explain this connection");
    const payload = JSON.parse(prompt.split("Canvas context (reference data):\n")[1]!);
    expect(payload.selectedId).toBe("ab");
    expect(payload.document).toEqual(diagram());
  });
});

it("ends connection arrows at node boundaries", () => {
  const [a, b] = diagram().nodes;
  expect(connectionPoints(a!, b!)).toEqual({ x1: 200, y1: 60, x2: 300, y2: 60 });
  expect(Object.values(connectionPoints(a!, a!)).every(Number.isFinite)).toBe(true);
});
