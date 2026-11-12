import "../../index.css";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { render } from "../../../test/render";
import { useBoardStore } from "../canvas/board";
import DiagramCanvasPanel from "./DiagramCanvasPanel";

vi.mock(import("../../state/canvas"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    canvasEnvironment: {
      ...actual.canvasEnvironment,
      save: { ...actual.canvasEnvironment.save, permissionAtom: () => Atom.make(true) },
    },
  };
});

it("keeps a comment attached to its pin across reopening and reload", async () => {
  const ref = scopeThreadRef(EnvironmentId.make("canvas-test"), ThreadId.make("canvas-thread"));
  const key = scopedThreadKey(ref);
  useBoardStore.setState({ boards: {} });
  await using screen = await render(
    <div style={{ width: 1000, height: 700 }}>
      <DiagramCanvasPanel threadRef={ref} composerTarget={ref} />
    </div>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask agent about the canvas" }));
  await userEvent.type(
    screen.getByRole("textbox", { name: "Canvas comment", exact: true }),
    "Clarify this connection",
  );
  await userEvent.click(screen.getByRole("button", { name: "Send comment" }));
  const before = useBoardStore.getState().boards[key]!.pins[0]!;
  expect(before.comments[0]?.text).toBe("Clarify this connection");
  await userEvent.click(screen.getByRole("button", { name: "Close comment" }));
  await userEvent.click(screen.getByRole("button", { name: "Zoom out" }));
  await userEvent.click(screen.getByRole("button", { name: "Open comment 1" }));
  await expect.element(screen.getByText("Clarify this connection")).toBeVisible();
  await screen.rerender(
    <div style={{ width: 900, height: 500 }}>
      <DiagramCanvasPanel key="reopened" threadRef={ref} composerTarget={ref} />
    </div>,
  );
  await expect.element(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("90%");
  const storage = useBoardStore.persist.getOptions().storage!;
  const saved = await storage.getItem("workbench:canvas:boards:v1");
  useBoardStore.setState({ boards: {} });
  await storage.setItem("workbench:canvas:boards:v1", saved!);
  await useBoardStore.persist.rehydrate();
  expect(useBoardStore.getState().boards[key]!.pins[0]).toEqual(before);
});
