import "../../index.css";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { render } from "../../../test/render";
import { useCanvasStore } from "../canvas/store";
import { emptyCanvas } from "../canvas/document";
import { useComposerDraftStore } from "../../composerDraftStore";
import DiagramCanvasPanel from "./DiagramCanvasPanel";

it("adds selected diagram context to an existing draft and undoes deletion", async () => {
  const ref = scopeThreadRef(EnvironmentId.make("canvas-test"), ThreadId.make("canvas-thread"));
  const key = scopedThreadKey(ref);
  useCanvasStore.setState({
    documents: {
      [key]: {
        ...emptyCanvas,
        nodes: [
          { id: "agent", label: "Agent", detail: "Runs tools", x: 40, y: 40 },
          { id: "tool", label: "Tool", detail: "", x: 320, y: 40 },
        ],
        edges: [{ id: "calls", from: "agent", to: "tool", label: "Calls" }],
      },
    },
    history: {},
  });
  useComposerDraftStore.getState().setPrompt(ref, "Existing question");
  await using screen = await render(<DiagramCanvasPanel threadRef={ref} composerTarget={ref} />);
  await userEvent.click(screen.getByRole("button", { name: "Connection: Calls", exact: true }));
  await expect.element(screen.getByRole("textbox", { name: "Element label" })).toHaveValue("Calls");
  await userEvent.click(screen.getByRole("button", { name: "Node: Agent", exact: true }));
  await userEvent.type(
    screen.getByRole("textbox", { name: "Ask about canvas selection" }),
    "Explain this",
  );
  await userEvent.click(screen.getByRole("button", { name: "Add canvas question to chat" }));
  const draft = useComposerDraftStore.getState().getComposerDraft(ref)?.prompt;
  expect(draft).toContain("Existing question");
  expect(draft).toContain('"selectedId": "agent"');
  expect(draft).toContain("Explain this");
  await userEvent.click(screen.getByRole("button", { name: "Remove selected" }));
  expect(useCanvasStore.getState().documents[key]?.nodes).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Undo canvas change" }));
  await expect
    .element(screen.getByRole("button", { name: "Node: Agent", exact: true }))
    .toBeVisible();
});
