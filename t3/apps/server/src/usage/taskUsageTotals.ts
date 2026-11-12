import type { TaskUsageRow, TurnTokenUsage } from "@t3tools/contracts";

export function addMainUsage(row: TaskUsageRow, usage: TurnTokenUsage | undefined): TaskUsageRow {
  return {
    ...row,
    mainTurns: row.mainTurns + 1,
    missingMainTurns: row.missingMainTurns + (usage?.usageStatus === "complete" ? 0 : 1),
    mainInput: row.mainInput + (usage?.inputTokens ?? 0),
    mainOutput: row.mainOutput + (usage?.outputTokens ?? 0),
  };
}
