// Mermaid labels carry HTML that Excalidraw would show literally. Generics such as List<String>
// are not formatting, so only known formatting tags are removed.
const FORMATTING_TAG =
  /<\/?(?:b|strong|i|em|u|s|small|sub|sup|span|code|p|div|font)(?:\s[^>]*)?>/gi;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

export function plainDiagramText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(FORMATTING_TAG, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .split("\n")
    .map((line) => line.trim())
    .join("\n");
}

// Colours are for the stored light scene; Excalidraw inverts lightness and keeps hue in dark mode.
const TEXT = "#1e1e1e";
const EDGE = "#5c636a";
const NODE = { backgroundColor: "#e4e9f2", strokeColor: "#4c5a70" };
const DECISION = { backgroundColor: "#e8e0ff", strokeColor: "#6741d9" };
const GROUP = {
  backgroundColor: "#f4f1e8",
  strokeColor: "#a39e93",
  strokeStyle: "dashed" as const,
};

function hexToHsl(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  const digits = match[1].length === 3 ? [...match[1]].map((d) => d + d).join("") : match[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) / 6
      : max === g
        ? ((b - r) / d + 2) / 6
        : ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** A light fill and readable border in the hue of an author's colours, whatever their lightness. */
export function tintedColors(fill: string | undefined, stroke: string | undefined) {
  const fromFill = fill ? hexToHsl(fill) : null;
  const fromStroke = stroke ? hexToHsl(stroke) : null;
  const source = fromFill && fromFill[1] >= 0.15 ? fromFill : (fromStroke ?? fromFill);
  if (!source || source[1] < 0.15) return NODE;
  const [h, s] = source;
  return {
    backgroundColor: hslToHex(h, clamp(s, 0.45, 0.8), 0.91),
    strokeColor: hslToHex(h, clamp(s, 0.5, 0.75), 0.42),
  };
}

interface SkeletonLike {
  type: string;
  backgroundColor?: string;
  strokeColor?: string;
  label?: { text: string; verticalAlign?: string };
}

export function styleFlowchartElement<T extends SkeletonLike>(element: T): T {
  if (element.type === "arrow") {
    return {
      ...element,
      strokeColor: EDGE,
      ...(element.label ? { label: { ...element.label, strokeColor: TEXT } } : {}),
    };
  }
  if (!element.label || !["rectangle", "diamond", "ellipse"].includes(element.type)) return element;
  const custom = element.backgroundColor && element.backgroundColor !== "transparent";
  const colors =
    element.label.verticalAlign === "top"
      ? GROUP
      : custom
        ? tintedColors(element.backgroundColor, element.strokeColor)
        : element.type === "diamond"
          ? DECISION
          : NODE;
  return {
    ...element,
    ...colors,
    fillStyle: "solid",
    label: { ...element.label, strokeColor: TEXT },
  };
}
