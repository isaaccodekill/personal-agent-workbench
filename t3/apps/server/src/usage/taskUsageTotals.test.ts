import { expect, it } from "@effect/vitest";
import { ThreadId, type TaskUsageRow } from "@t3tools/contracts";
import { addMainUsage } from "./taskUsageTotals.ts";
const row: TaskUsageRow = {
  threadId: ThreadId.make("task"),
  title: "Task",
  mainInput: 0,
  mainOutput: 0,
  mainTurns: 0,
  missingMainTurns: 0,
  shadowInput: 0,
  shadowOutput: 0,
  shadowReviews: 0,
  missingShadowReviews: 0,
  shadowCost: 0,
};
it("sums provider turn totals without adding cached or reasoning subsets twice", () => {
  const total = addMainUsage(row, {
    usageStatus: "complete",
    usageScope: "main_agent",
    inputTokens: 100,
    cachedInputTokens: 80,
    outputTokens: 30,
    reasoningTokens: 20,
    hasSubagents: false,
  });
  expect(total.mainInput).toBe(100);
  expect(total.mainOutput).toBe(30);
  expect(total.missingMainTurns).toBe(0);
  const partial = addMainUsage(total, {
    usageStatus: "partial",
    usageScope: "main_agent",
    inputTokens: 5,
    hasSubagents: false,
  });
  expect(partial.mainInput).toBe(105);
  expect(addMainUsage(partial, undefined).missingMainTurns).toBe(2);
});
