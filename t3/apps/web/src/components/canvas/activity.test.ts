import { expect, it } from "vite-plus/test";
import { canvasActivity } from "./activity";
it("does not mislabel blocked, disconnected, or finished work as thinking", () => {
  const value = {
    connected: true,
    busy: false,
    active: true,
    approvals: false,
    input: false,
    ended: false,
    status: "running",
    proposal: false,
  };
  expect(canvasActivity({ ...value, approvals: true })).toContain("Approval needed");
  expect(canvasActivity({ ...value, input: true })).toContain("question");
  expect(canvasActivity({ ...value, connected: false })).toContain("Connection lost");
  expect(canvasActivity({ ...value, error: "Model unavailable" })).toBe("Model unavailable");
  expect(canvasActivity({ ...value, proposal: true })).toContain("review");
  expect(canvasActivity({ ...value, ended: true })).toContain("finishing");
  expect(canvasActivity({ ...value, active: false, status: "interrupted" })).toContain("Stopped");
  expect(canvasActivity({ ...value, tool: "Reading canvas" })).toBe("Reading canvas");
});
