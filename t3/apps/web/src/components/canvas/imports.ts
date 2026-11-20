import { restoreElements } from "@excalidraw/excalidraw";
import { randomUUID } from "../../lib/utils";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { plainDiagramText, styleFlowchartElement } from "./mermaidStyle";

export function parseExcalidraw(source: string) {
  if (source.length > 500_000) throw new Error("Diagram is too large.");
  const value: unknown = JSON.parse(source);
  if (
    !value ||
    typeof value !== "object" ||
    !("type" in value) ||
    value.type !== "excalidraw" ||
    !("elements" in value) ||
    !Array.isArray(value.elements) ||
    value.elements.length > 2000
  ) {
    throw new Error("Expected an Excalidraw scene with an elements array.");
  }
  const ids = new Set<string>();
  for (const element of value.elements) {
    if (
      !element ||
      typeof element !== "object" ||
      typeof element.id !== "string" ||
      ids.has(element.id) ||
      ![element.x, element.y, element.width, element.height].every(Number.isFinite)
    ) {
      throw new Error("Diagram elements must have unique IDs and finite positions and sizes.");
    }
    ids.add(element.id);
  }
  const files: BinaryFiles = {};
  if ("files" in value && value.files && typeof value.files === "object") {
    for (const [id, file] of Object.entries(value.files)) {
      if (
        !file ||
        typeof file !== "object" ||
        typeof file.dataURL !== "string" ||
        !/^data:image\/(png|jpeg|webp|gif|svg\+xml);/.test(file.dataURL) ||
        file.id !== id ||
        typeof file.mimeType !== "string" ||
        !Number.isFinite(file.created)
      ) {
        throw new Error("Diagram images must be embedded image data.");
      }
      files[id] = file;
    }
  }
  const restored = restoreElements(value.elements as ExcalidrawElement[], null, {
    repairBindings: true,
  });
  const remapped = new Map(restored.map((e) => [e.id, randomUUID()]));
  const groups = new Map(restored.flatMap((e) => e.groupIds).map((id) => [id, randomUUID()]));
  const elements = restored.map((e) => ({
    ...e,
    id: remapped.get(e.id)!,
    groupIds: e.groupIds.map((id) => groups.get(id)!),
    frameId: e.frameId ? (remapped.get(e.frameId) ?? null) : null,
    boundElements:
      e.boundElements?.flatMap((b) =>
        remapped.has(b.id) ? [{ ...b, id: remapped.get(b.id)! }] : [],
      ) ?? null,
    ...("containerId" in e
      ? { containerId: e.containerId ? (remapped.get(e.containerId) ?? null) : null }
      : {}),
    ...("startBinding" in e
      ? {
          startBinding:
            e.startBinding && remapped.has(e.startBinding.elementId)
              ? { ...e.startBinding, elementId: remapped.get(e.startBinding.elementId)! }
              : null,
          endBinding:
            e.endBinding && remapped.has(e.endBinding.elementId)
              ? { ...e.endBinding, elementId: remapped.get(e.endBinding.elementId)! }
              : null,
        }
      : {}),
  }));
  return { elements, files };
}

export async function renderMermaid(source: string) {
  const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
  const config = {
    theme: "base",
    maxEdges: 400,
    maxTextSize: 50000,
    themeVariables: {
      fontSize: "18px",
      fontFamily: "Arial, sans-serif",
      primaryColor: "#f0f0f0",
      primaryTextColor: "#242424",
      primaryBorderColor: "#939393",
      secondaryColor: "#f7f7f7",
      tertiaryColor: "#e8e8e8",
      lineColor: "#737373",
      textColor: "#242424",
      mainBkg: "#f0f0f0",
      nodeBorder: "#939393",
      clusterBkg: "#f7f7f7",
      clusterBorder: "#b0b0b0",
      edgeLabelBackground: "#f7f7f7",
    },
  };
  const parsed = await parseMermaidToExcalidraw(source, config);
  const flowchart = /^\s*(?:flowchart|graph)\b/m.test(source);
  parsed.elements = parsed.elements.map((element) => {
    const styled = flowchart ? styleFlowchartElement(element) : element;
    return {
      ...styled,
      roughness: 0,
      fontFamily: 2,
      ...("text" in styled && typeof styled.text === "string"
        ? { text: plainDiagramText(styled.text) }
        : {}),
      ...("label" in styled && styled.label
        ? { label: { ...styled.label, text: plainDiagramText(styled.label.text), fontFamily: 2 } }
        : {}),
    };
  });
  if (/^\s*sequenceDiagram\b/m.test(source)) {
    // Sequence messages cross lifelines; binding to actor headers makes history snap them upward.
    parsed.elements = parsed.elements.map((element) =>
      element.type === "arrow" ? { ...element, start: undefined, end: undefined } : element,
    );
  }
  return parsed;
}
