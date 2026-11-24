import * as Effect from "effect/Effect";

type MermaidApi = { readonly parse: (source: string) => Promise<unknown> };

let loaded: Promise<MermaidApi> | undefined;

// Mermaid sanitizes label text with DOMPurify, which is inert without a browser window.
// Parsing only needs the label text to pass through, so give DOMPurify identity behaviour.
const loadMermaid = (): Promise<MermaidApi> =>
  (loaded ??= (async () => {
    const { default: purify } = await import("dompurify");
    const inert = purify as unknown as Record<string, unknown>;
    if (typeof inert.sanitize !== "function") {
      Object.assign(inert, {
        sanitize: (value: unknown) => String(value),
        addHook: () => undefined,
        removeHook: () => undefined,
        removeHooks: () => undefined,
      });
    }
    const { default: mermaid } = await import("mermaid");
    return mermaid;
  })());

const firstLines = (message: string) =>
  message
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .slice(0, 4)
    .join("\n");

/** Mermaid's parse error for a diagram that would not render, or undefined when it parses. */
export const mermaidSyntaxError = (source: string): Effect.Effect<string | undefined> =>
  Effect.promise(async () => {
    let mermaid: MermaidApi;
    try {
      mermaid = await loadMermaid();
    } catch {
      // A validator that cannot load must not block saving diagrams.
      return undefined;
    }
    try {
      await mermaid.parse(source);
      return undefined;
    } catch (error) {
      return firstLines(error instanceof Error ? error.message : String(error));
    }
  });
