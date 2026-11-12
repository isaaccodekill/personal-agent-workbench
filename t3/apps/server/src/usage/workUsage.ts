import { ThreadId, type WorkUsageRow, type WorkToolUsage } from "@t3tools/contracts";

export interface WorkRunRecord {
  id: string;
  threadId: string;
  threadTitle: string;
  request: string | null;
  model: string | null;
  status: string;
  startedAt: string;
  completedAt: string | null;
  subagents: number;
}
export interface WorkToolRecord {
  id: string;
  runId: string;
  name: string;
  title: string | null;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  outputChars: number;
  input: string | null;
}
function duration(start: string | null, end: string | null) {
  if (!start || !end) return null;
  const elapsed = Date.parse(end) - Date.parse(start);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
}
export function makeWorkRow(run: WorkRunRecord): WorkUsageRow {
  const raw = run.request?.trim() ?? "";
  const commentAt = raw.lastIndexOf("\n\nComment:");
  const request =
    raw.startsWith("You are replying inside a pinned canvas comment.") && commentAt >= 0
      ? raw.slice(commentAt + "\n\nComment:".length).trim()
      : (raw.split("\n\n<canvas-request>")[0] ?? raw);
  return {
    id: run.id,
    threadId: ThreadId.make(run.threadId),
    threadTitle: run.threadTitle,
    request: request.slice(0, 4000) || "Request text unavailable",
    model: run.model ?? "Unknown model",
    status: run.status,
    startedAt: run.startedAt,
    durationMs: duration(run.startedAt, run.completedAt),
    inputTokens: 0,
    outputTokens: 0,
    usageComplete: false,
    providerTurns: 0,
    subagents: run.subagents,
    tools: [],
    shadowReviews: 0,
    shadowInput: 0,
    shadowOutput: 0,
    shadowCost: 0,
    shadowFindings: 0,
    shadowDismissed: 0,
  };
}
export function summarizeWorkTools(records: readonly WorkToolRecord[]): readonly WorkToolUsage[] {
  const seen = new Set<string>();
  return records.map((tool) => {
    const meaningfulInput =
      tool.input?.trim() && !/^(tool|unknown|shell|command_execution)$/i.test(tool.input.trim());
    const key = meaningfulInput ? JSON.stringify([tool.name, tool.input]) : null;
    const repeated = key !== null && seen.has(key);
    if (key !== null) seen.add(key);
    return {
      id: tool.id,
      name: tool.name,
      title: (!tool.title || tool.title === "Tool"
        ? `${tool.name.replaceAll("_", " ")} · details unavailable`
        : tool.title
      ).slice(0, 300),
      status: tool.status,
      durationMs: duration(tool.startedAt, tool.completedAt),
      outputChars: tool.outputChars,
      repeated,
      startedAt: tool.startedAt,
      completedAt: tool.completedAt,
    };
  });
}
