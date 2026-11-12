import type { EnvironmentId, WorkUsageRow } from "@t3tools/contracts";
export type UsageWork = WorkUsageRow & { environmentId: EnvironmentId; environmentLabel: string };
export const workKey = (work: UsageWork) => `${work.environmentId}:${work.id}`;
export const workTokens = (work: UsageWork) =>
  work.inputTokens + work.outputTokens + work.shadowInput + work.shadowOutput;
export const toolFailed = (status: string) => status === "failed";
export function workCategory(request: string) {
  if (/\b(docker|compose|start.*service|server.*start|deploy|container)\b/i.test(request))
    return "Operations";
  if (/^(review|audit|inspect|discuss .*review|check .*security)\b/i.test(request.trim()))
    return "Review";
  if (/\b(canvas|diagram|illustrat|visualiz|mermaid|uml)/i.test(request)) return "Visuals";
  if (/\b(create|fix|implement|build|code|test|refactor)\b/i.test(request)) return "Development";
  return "Other";
}
export interface WorkInsight {
  id: string;
  title: string;
  observation: string;
  suggestion: string;
  validation: string;
  evidence: readonly UsageWork[];
  kind: "Repeated calls" | "Failures" | "Context size";
}
export function workInsights(work: readonly UsageWork[]): readonly WorkInsight[] {
  const rules = [
    {
      id: "repeat",
      kind: "Repeated calls" as const,
      title: "Check repeated tool calls",
      matches: (r: UsageWork) => r.tools.filter((t) => t.repeated).length >= 2,
      observation:
        "These requests contain at least two repeated calls with the same recorded tool name and input. Repetition may be necessary when files or service state change.",
      suggestion:
        "Check whether earlier results were still valid. If so, teach the relevant skill to reuse them; if not, keep the repeat checks.",
      validation:
        "Repeat the workflow and confirm that it still checks changed state, while avoiding identical reads of unchanged material.",
    },
    {
      id: "failure",
      kind: "Failures" as const,
      title: "Investigate recurring tool failures",
      matches: (r: UsageWork) => r.tools.filter((t) => toolFailed(t.status)).length >= 2,
      observation:
        "These requests contain at least two tools recorded as failed. A failed tool call is not necessarily an agent mistake.",
      suggestion:
        "Inspect the failure messages. Consider a prerequisite check or a documented recovery step in the relevant workflow skill.",
      validation:
        "Test both the healthy path and the same failure condition. Confirm the change improves recovery without hiding errors.",
    },
    {
      id: "output",
      kind: "Context size" as const,
      title: "Review large tool results",
      matches: (r: UsageWork) => r.tools.some((t) => t.outputChars >= 20000),
      observation:
        "These requests include a saved tool result of at least 20,000 characters. Saved size is a signal to inspect; it is not a measurement of billed tokens.",
      suggestion:
        "Check whether a targeted search, selected lines, or a summary could supply the same evidence with less output.",
      validation:
        "Run the same task with narrower retrieval. Compare correctness and reported model tokens before adopting the change.",
    },
  ];
  return rules.flatMap(({ matches, ...rule }) => {
    const evidence = work.filter(matches);
    return evidence.length ? [{ ...rule, evidence }] : [];
  });
}
