import { describe, expect, it } from "vite-plus/test";
import { plainDiagramText, tintedColors } from "./mermaidStyle";

describe("mermaid canvas styling", () => {
  it("turns label markup into plain lines without touching generics", () => {
    expect(plainDiagramText("Answer writer sees:<br/>pages read<br><b>no snippets</b>")).toBe(
      "Answer writer sees:\npages read\nno snippets",
    );
    expect(plainDiagramText("List<String> &amp; Map&lt;K, V&gt;")).toBe("List<String> & Map<K, V>");
  });
  it("keeps an author's hue but makes dark-theme fills light", () => {
    const { backgroundColor, strokeColor } = tintedColors("#3a1d1d", "#e5484d");
    expect(backgroundColor).toMatch(/^#f/);
    expect(parseInt(strokeColor.slice(1, 3), 16)).toBeGreaterThan(
      parseInt(strokeColor.slice(3, 5), 16),
    );
  });
});
