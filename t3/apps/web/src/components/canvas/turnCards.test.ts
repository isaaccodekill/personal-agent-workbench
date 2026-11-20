import { describe, expect, it } from "vite-plus/test";
import { canvasTurnCards } from "./turnCards";

const row = (position: number, id: string, type: string, extra = {}) => ({
  position,
  sourceThreadId: "thread",
  item: { id, type, runId: "run", status: "completed", ...extra },
});
describe("canvas turn cards", () => {
  it("keeps creations and later updates beside their own replies", () => {
    const rows = [
      row(0, "create", "dynamic_tool", {
        toolName: "mcp__t3__canvas_create",
        input: { id: "car", title: "Car" },
      }),
      row(1, "reply", "assistant_message"),
      row(2, "update", "dynamic_tool", {
        toolName: "t3-code.canvas_propose_update",
        input: JSON.stringify({ diagramId: "car" }),
      }),
      row(3, "reply2", "assistant_message"),
    ];
    expect(canvasTurnCards(rows, "reply")).toEqual([
      { key: "create", diagramId: "car", title: "Car", update: false },
    ]);
    expect(canvasTurnCards(rows, "reply2")).toEqual([
      { key: "update", diagramId: "car", title: "Diagram update", update: true },
    ]);
  });
  it("does not claim failed, malformed, other-run, or cross-thread calls created diagrams", () => {
    const tool = { toolName: "canvas_create", input: { id: "car" } };
    const rows = [
      row(0, "failed", "dynamic_tool", { ...tool, status: "failed" }),
      row(1, "other-run", "dynamic_tool", { ...tool, runId: "other" }),
      row(2, "bad", "dynamic_tool", { ...tool, input: "{" }),
      row(3, "cross-thread", "dynamic_tool", {
        ...tool,
        input: { id: "car", threadId: "elsewhere" },
      }),
      row(4, "reply", "assistant_message"),
    ];
    expect(canvasTurnCards(rows, "reply")).toEqual([]);
  });
});
