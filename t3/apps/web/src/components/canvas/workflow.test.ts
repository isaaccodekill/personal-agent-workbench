import { expect, it } from "vite-plus/test";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { diagramProposals } from "./workflow";

const diagram = { id: "arch", format: "excalidraw" as const, source: "{}", revision: 1 };
const shape = (sourceId: string, isDeleted = false) =>
  ({
    id: `${sourceId}-shape`,
    isDeleted,
    customData: { canvasSourceId: sourceId },
  }) as unknown as ExcalidrawElement;

it("draws a diagram the board has never seen", () => {
  expect(diagramProposals([diagram], { elements: [], sources: [] })).toMatchObject([
    { serverDiagramId: "arch", source: "{}" },
  ]);
});

it("redraws a recorded diagram whose shapes never reached the board", () => {
  const [proposal] = diagramProposals([diagram], {
    elements: [shape("other")],
    sources: [{ id: "arch", source: "{}" }],
  });
  expect(proposal).toMatchObject({ serverDiagramId: "arch" });
  // Drawn as new: a targetId would make it a replacement of shapes that do not exist.
  expect(proposal).not.toHaveProperty("targetId");
});

it("leaves a drawn diagram alone, and does not restore one the user deleted", () => {
  const sources = [{ id: "arch", source: "{}" }];
  expect(diagramProposals([diagram], { elements: [shape("arch")], sources })).toEqual([]);
  expect(diagramProposals([diagram], { elements: [shape("arch", true)], sources })).toEqual([]);
});

it("replaces a drawn diagram whose shared source changed", () => {
  const [proposal] = diagramProposals([{ ...diagram, source: '{"v":2}', revision: 2 }], {
    elements: [shape("arch")],
    sources: [{ id: "arch", source: "{}" }],
  });
  expect(proposal).toMatchObject({ serverDiagramId: "arch", targetId: "arch", serverRevision: 2 });
});
