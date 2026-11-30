import { DEFAULT_THEMES, preloadHighlighter } from "@pierre/diffs";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { render } from "../../../test/render";

import { isMacPlatform } from "~/lib/utils";
import { isCodeViewEvent } from "~/lib/codeViewFocus";
import { resolveDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";
import ReadOnlyCodeView from "./ReadOnlyCodeView";

it("opens the code view's own find for Cmd/Ctrl+F, and is recognised as a code view", async () => {
  await preloadHighlighter({
    themes: [
      ...Object.values(DEFAULT_THEMES),
      resolveDiffThemeName("light"),
      resolveDiffThemeName("dark"),
    ],
    langs: ["typescript"],
    preferredHighlighter: PREFERRED_HIGHLIGHTER,
  });
  const container = document.createElement("div");
  container.style.cssText = "display: flex; width: 700px; height: 400px;";
  await using screen = await render(
    <ReadOnlyCodeView name="tools.ts" text={"const alpha = 1;\nconst needle = alpha;\n"} />,
    { container },
  );
  const surface = await vi.waitFor(
    () => {
      const element = screen.container.querySelector<HTMLElement>(".file-preview-virtualizer");
      expect(element?.querySelector("diffs-container")).toBeTruthy();
      return element!;
    },
    { timeout: 10_000 },
  );

  const isMac = isMacPlatform(navigator.platform);
  const keydown = new KeyboardEvent("keydown", {
    key: "f",
    code: "KeyF",
    metaKey: isMac,
    ctrlKey: !isMac,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  let seenByChat: boolean | undefined;
  const chatListener = (event: KeyboardEvent) => {
    seenByChat = isCodeViewEvent(event);
  };
  window.addEventListener("keydown", chatListener, true);
  try {
    surface.focus();
    surface.dispatchEvent(keydown);
  } finally {
    window.removeEventListener("keydown", chatListener, true);
  }

  // Thread find checks this before claiming the shortcut, so the code view keeps it.
  expect(seenByChat).toBe(true);
  await vi.waitFor(() => expect(surface.querySelector("[data-search-panel]")).toBeTruthy(), {
    timeout: 5_000,
  });
});
