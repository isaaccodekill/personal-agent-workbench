import type { CanvasBoard, CanvasPin } from "./board";

export interface CanvasFocus {
  elementId: string;
  diagramId?: string | undefined;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
const svgCache = new Map<string, Omit<CanvasFocus, "elementId">[]>();
function svgRegions(dataURL: string) {
  const cached = svgCache.get(dataURL);
  if (cached) return cached;
  const regions: Omit<CanvasFocus, "elementId">[] = [];
  if (!dataURL.startsWith("data:image/svg+xml")) return regions;
  try {
    const body = dataURL.slice(dataURL.indexOf(",") + 1);
    const xml = new DOMParser().parseFromString(
      dataURL.slice(0, dataURL.indexOf(",")).includes("base64")
        ? atob(body)
        : decodeURIComponent(body),
      "image/svg+xml",
    );
    const view = xml.documentElement
      .getAttribute("viewBox")
      ?.split(/[\s,]+/)
      .map(Number);
    if (!view || view.length !== 4 || !view[2] || !view[3]) return regions;
    for (const node of xml.querySelectorAll("g.node")) {
      const translate = node
        .getAttribute("transform")
        ?.match(/^translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)$/);
      const outline = node.querySelector(".label-container path")?.getAttribute("d");
      // Mermaid UML emits an uncurved M/L outline before its decorative strokes.
      if (!translate || !outline || /[a-kno-z]/i.test(outline)) continue;
      const points = outline.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      const xs = points.filter((_, i) => i % 2 === 0),
        ys = points.filter((_, i) => i % 2 === 1);
      const label = node.querySelector(".label-group .nodeLabel")?.textContent?.trim();
      if (!label || xs.length < 3 || xs.length !== ys.length) continue;
      regions.push({
        label,
        x: (Number(translate[1]) + Math.min(...xs) - view[0]!) / view[2],
        y: (Number(translate[2]) + Math.min(...ys) - view[1]!) / view[3],
        width: (Math.max(...xs) - Math.min(...xs)) / view[2],
        height: (Math.max(...ys) - Math.min(...ys)) / view[3],
      });
    }
  } catch {
    return regions;
  }
  if (svgCache.size >= 32) svgCache.clear();
  svgCache.set(dataURL, regions);
  return regions;
}
export function canvasFocusTargets(board: CanvasBoard): CanvasFocus[] {
  return board.elements
    .filter((e) => !e.isDeleted)
    .flatMap((e) => {
      const diagramId =
        typeof e.customData?.canvasSourceId === "string" ? e.customData.canvasSourceId : undefined;
      if (e.type === "image" && e.fileId) {
        const file = board.files[e.fileId];
        return file
          ? svgRegions(file.dataURL).map((r) => ({
              ...r,
              elementId: e.id,
              diagramId,
              x: e.x + r.x * e.width,
              y: e.y + r.y * e.height,
              width: r.width * e.width,
              height: r.height * e.height,
            }))
          : [];
      }
      if (e.type === "text" && e.containerId) return [];
      const label =
        e.type === "text"
          ? e.text
          : board.elements.find((t) => t.type === "text" && t.containerId === e.id);
      return [
        {
          elementId: e.id,
          diagramId,
          label: (typeof label === "string"
            ? label
            : label && "text" in label
              ? label.text
              : e.type
          ).slice(0, 120),
          x: e.x,
          y: e.y,
          width: Math.max(1, e.width),
          height: Math.max(1, e.height),
        },
      ];
    });
}
export function resolveCanvasFocus(
  board: CanvasBoard,
  pin: Pick<CanvasPin, "x" | "y" | "focus">,
): CanvasFocus {
  const targets = canvasFocusTargets(board);
  const distance = (t: CanvasFocus) =>
    Math.hypot(
      Math.max(t.x - pin.x, 0, pin.x - t.x - t.width),
      Math.max(t.y - pin.y, 0, pin.y - t.y - t.height),
    );
  const anchor = pin.focus;
  const target = anchor
    ? targets.find(
        (t) =>
          t.diagramId === anchor.diagramId &&
          t.label === anchor.label &&
          (t.elementId === anchor.elementId || !!t.diagramId),
      )
    : targets
        .filter((t) => distance(t) < 80)
        .sort((a, b) => distance(a) - distance(b) || a.width * a.height - b.width * b.height)[0];
  return (
    target ?? {
      elementId: "",
      label: pin.focus ? `${pin.focus.label} (original area)` : "Selected area",
      x: pin.x - 60,
      y: pin.y - 60,
      width: 120,
      height: 120,
    }
  );
}

export function focusedMermaidSource(source: string, label: string): string | null {
  if (!source.trimStart().startsWith("classDiagram")) return null;
  const start = source.indexOf(`class ${label} {`);
  const end = start >= 0 ? source.indexOf("}", start) : -1;
  return end >= 0 ? `classDiagram\n${source.slice(start, end + 1)}` : null;
}
