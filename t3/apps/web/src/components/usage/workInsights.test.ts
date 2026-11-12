import { expect, it } from "vite-plus/test";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { workInsights, type UsageWork } from "./workInsights";
const row: UsageWork = {
  id: "run",
  threadId: ThreadId.make("thread"),
  threadTitle: "Task",
  request: "Start Docker",
  model: "test",
  status: "completed",
  startedAt: "2026-11-12T12:00:00Z",
  durationMs: 1000,
  inputTokens: 100,
  outputTokens: 20,
  usageComplete: true,
  providerTurns: 1,
  subagents: 0,
  tools: [],
  shadowReviews: 0,
  shadowInput: 0,
  shadowOutput: 0,
  shadowCost: 0,
  shadowFindings: 0,
  shadowDismissed: 0,
  environmentId: EnvironmentId.make("local"),
  environmentLabel: "Local",
};
it("links findings to the exact request and leaves a single repeat or failure unflagged", () => {
  const tool = {
    id: "1",
    name: "read",
    title: "Read",
    status: "failed",
    durationMs: 20,
    outputChars: 100,
    repeated: true,
  };
  expect(workInsights([{ ...row, tools: [tool] }])).toEqual([]);
  const evidence = { ...row, tools: [tool, { ...tool, id: "2", outputChars: 20000 }] };
  const insights = workInsights([evidence, row]);
  expect(insights.map((i) => i.id)).toEqual(["repeat", "failure", "output"]);
  for (const insight of insights) expect(insight.evidence).toEqual([evidence]);
});
