import { expect, it } from "@effect/vitest";
import { summarizeWorkTools } from "./workUsage.ts";
it("only marks identical nonempty inputs repeated and does not invent missing durations", () => {
  const base = {
    id: "1",
    runId: "r",
    name: "read",
    title: null,
    status: "completed",
    startedAt: null,
    completedAt: null,
    outputChars: 20,
    input: "a",
  };
  const tools = summarizeWorkTools([
    base,
    { ...base, id: "2", input: "b" },
    { ...base, id: "3" },
    { ...base, id: "4", input: null },
    { ...base, id: "5", input: null },
    { ...base, id: "6", input: "Tool" },
    { ...base, id: "7", input: "Tool" },
  ]);
  expect(tools.map((t) => t.repeated)).toEqual([false, false, true, false, false, false, false]);
  expect(tools[0]?.durationMs).toBeNull();
});

it("preserves timestamps for trace positioning without inventing an end for an active tool", () => {
  const start = "2026-11-12T12:00:05.000Z";
  const tools = summarizeWorkTools([
    {
      id: "span",
      runId: "run",
      name: "shell",
      title: "Run",
      status: "running",
      startedAt: start,
      completedAt: null,
      outputChars: 0,
      input: null,
    },
  ]);
  expect(tools[0]).toMatchObject({ startedAt: start, completedAt: null, durationMs: null });
});
