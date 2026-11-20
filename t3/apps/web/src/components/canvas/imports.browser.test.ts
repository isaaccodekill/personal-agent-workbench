import { expect, it } from "vite-plus/test";
import { parseExcalidraw, renderMermaid } from "./imports";
import { canvasContext, emptyBoard, diagramBlocks } from "./board";

it("remaps imported identities and bindings so adding a scene twice cannot overwrite it", () => {
  const source = JSON.stringify({
    type: "excalidraw",
    elements: [
      {
        id: "box",
        type: "rectangle",
        x: 20,
        y: 40,
        width: 160,
        height: 80,
        boundElements: [{ id: "label", type: "text" }],
      },
      {
        id: "label",
        type: "text",
        text: "Agent",
        x: 30,
        y: 50,
        width: 100,
        height: 20,
        containerId: "box",
        fontSize: 20,
        fontFamily: 2,
      },
    ],
  });
  const first = parseExcalidraw(source),
    second = parseExcalidraw(source);
  expect(first.elements[0]!.id).not.toBe(second.elements[0]!.id);
  expect(first.elements[0]!.boundElements?.[0]?.id).toBe(first.elements[1]!.id);
  const label = first.elements[1]!;
  expect("containerId" in label && label.containerId).toBe(first.elements[0]!.id);
  const context = JSON.parse(
    canvasContext({ ...emptyBoard, elements: first.elements }, { x: 40, y: 60 }),
  );
  expect(context.nearbyElements.find((e: { text?: string }) => e.text === "Agent")).toBeDefined();
  expect(() =>
    parseExcalidraw('{"type":"excalidraw","elements":[{"id":"bad","x":null}]}'),
  ).toThrow();
  expect(() =>
    parseExcalidraw(
      JSON.stringify({
        type: "excalidraw",
        elements: [],
        files: { image: { id: "image", dataURL: "https://example.com/private.png" } },
      }),
    ),
  ).toThrow();
  expect(diagramBlocks("Explanation\n```mermaid\nflowchart LR\nA-->B\n```")).toEqual([
    { format: "mermaid", source: "flowchart LR\nA-->B" },
  ]);
});

it("keeps sequence messages on their lifelines instead of binding to participant headers", async () => {
  const flowchart = await renderMermaid(
    'flowchart TD\n  Q --> S\n  subgraph R["1. Research"]\n    S --> F\n  end',
  );
  expect(flowchart.elements.some((element) => element.type === "image")).toBe(false);
  expect(flowchart.elements.some((element) => element.type === "arrow")).toBe(true);
  const parsed = await renderMermaid(`sequenceDiagram
    participant U as You
    participant C as Canvas
    participant A as Agent
    U->>C: Pin a question
    C->>A: Send nearby diagram context
    A-->>C: Explain inside the comment`);
  const arrows = parsed.elements.filter((element) => element.type === "arrow");
  expect(arrows).toHaveLength(3);
  for (const arrow of arrows) {
    expect("start" in arrow && arrow.start).toBeUndefined();
    expect("end" in arrow && arrow.end).toBeUndefined();
  }
  expect(new Set(arrows.map((arrow) => arrow.y)).size).toBe(3);
});

it("targets a UML class rather than its whole image and follows it after replacement", async () => {
  const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
  const { canvasFocusTargets, resolveCanvasFocus, focusedMermaidSource } = await import("./focus");
  const source =
    "classDiagram\n class Vehicle {\n +make: String\n }\n class Company\n Company --> Vehicle";
  const parsed = await renderMermaid(source);
  const elements = convertToExcalidrawElements(parsed.elements).map((e) => ({
    ...e,
    customData: { canvasSourceId: "cars" },
  }));
  const board = { ...emptyBoard, elements, files: parsed.files ?? {} };
  const vehicle = canvasFocusTargets(board).find((t) => t.label === "Vehicle")!;
  expect(vehicle).toBeDefined();
  expect(focusedMermaidSource(source, "Vehicle")).toBe(
    "classDiagram\nclass Vehicle {\n +make: String\n }",
  );
  expect(vehicle.width).toBeLessThan(elements[0]!.width);
  const pin = { x: vehicle.x + vehicle.width + 8, y: vehicle.y + vehicle.height / 2 };
  expect(resolveCanvasFocus(board, pin).label).toBe("Vehicle");
  const moved = {
    ...board,
    elements: elements.map((e) => ({ ...e, id: "replacement", x: e.x + 500 })),
  };
  expect(resolveCanvasFocus(moved, { ...pin, focus: vehicle }).label).toBe("Vehicle");
  expect(resolveCanvasFocus(moved, { ...pin, focus: vehicle }).x).toBe(vehicle.x + 500);
  expect(JSON.parse(canvasContext(board, pin)).focus.label).toBe("Vehicle");
});
