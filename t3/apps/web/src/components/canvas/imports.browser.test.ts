import { expect, it } from "vite-plus/test";
import { parseExcalidraw } from "./imports";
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
