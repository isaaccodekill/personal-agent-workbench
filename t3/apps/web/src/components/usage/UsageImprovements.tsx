import { useState } from "react";
import * as Schema from "effect/Schema";
import { ArrowRightIcon, CheckIcon, CopyIcon, ClipboardCheckIcon } from "lucide-react";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { workKey, type UsageWork, type WorkInsight } from "./workInsights";
const Dismissed = Schema.Array(Schema.String);
const fingerprint = (insight: WorkInsight) =>
  `${insight.id}:${insight.evidence.map(workKey).sort().join("|")}`;
export function UsageImprovements({
  insights,
  onEvidence,
}: {
  insights: readonly WorkInsight[];
  onEvidence: (row: UsageWork) => void;
}) {
  const [dismissed, setDismissed] = useLocalStorage<readonly string[], readonly string[]>(
    "t3:usage:improvements:dismissed:v1",
    [],
    Dismissed,
  );
  const [showDismissed, setShowDismissed] = useState(false);
  const visible = insights.filter((i) => showDismissed || !dismissed.includes(fingerprint(i)));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3">
        <div className="flex items-center gap-2 text-sm">
          <ClipboardCheckIcon className="size-4 text-muted-foreground" />
          <span>Evidence first. Changes stay under your control.</span>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setShowDismissed(!showDismissed)}>
          {showDismissed ? "Hide dismissed" : "Show dismissed"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        These are rule-based investigation prompts, not a model review or tested skill edits. They
        refresh with your selected period. No harness files change automatically.
      </p>
      {visible.map((insight) => (
        <ImprovementCard
          key={fingerprint(insight)}
          insight={insight}
          dismissed={dismissed.includes(fingerprint(insight))}
          onEvidence={onEvidence}
          onDismiss={() =>
            setDismissed((old) =>
              old.includes(fingerprint(insight))
                ? old.filter((id) => id !== fingerprint(insight))
                : [...old.slice(-99), fingerprint(insight)],
            )
          }
        />
      ))}
      {!visible.length && (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <ClipboardCheckIcon className="mx-auto mb-3 size-6 text-muted-foreground" />
          <h2 className="font-medium">Nothing flagged in this period</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            No visible requests met the current repeated-call, failure, or large-output checks. This
            does not mean the harness is optimal; try a wider period or inspect Work.
          </p>
        </div>
      )}
    </div>
  );
}
function ImprovementCard({
  insight,
  dismissed,
  onDismiss,
  onEvidence,
}: {
  insight: WorkInsight;
  dismissed: boolean;
  onDismiss: () => void;
  onEvidence: (row: UsageWork) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [proposal, setProposal] = useState(insight.suggestion);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    timeout: 1500,
    target: "review brief",
  });
  const brief = `${insight.title}\n\nObservation: ${insight.observation}\n\nProposed investigation: ${proposal}\n\nValidation plan (not run): ${insight.validation}\n\nEvidence:\n${insight.evidence.map((r) => `- ${r.request}\n  Conversation: ${r.threadTitle}\n  Request ID: ${r.id}\n  Thread ID: ${r.threadId}\n  Environment: ${r.environmentLabel}`).join("\n")}\n\nInspect these requests before editing a skill or tool description. Do not assume a repeated call is unnecessary. Propose the smallest change and verify the affected workflow.`;
  return (
    <article className="overflow-hidden rounded-xl border border-border">
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {insight.kind} · {insight.evidence.length} requests
          </span>
          <span>{dismissed ? "Dismissed" : "Needs investigation"} · Not tested</span>
        </div>
        <h2 className="text-base font-medium">{insight.title}</h2>
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          {insight.observation}
        </p>
        <p className="max-w-3xl text-sm leading-relaxed">
          <span className="font-medium">Suggested next step: </span>
          {insight.suggestion}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Close evidence" : "Review evidence"}{" "}
            <ArrowRightIcon className="size-3.5" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onDismiss}>
            {dismissed ? "Restore" : "Dismiss"}
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="grid gap-5 border-t bg-muted/15 p-5 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-medium">Recorded requests</h3>
            {insight.evidence.map((r) => (
              <button
                type="button"
                key={workKey(r)}
                className="block w-full rounded-lg border border-border p-3 text-left hover:bg-muted/40"
                onClick={() => onEvidence(r)}
              >
                <span className="line-clamp-3 text-sm">{r.request}</span>
                <span className="mt-2 block text-xs text-muted-foreground">
                  {r.threadTitle} · Inspect tool calls →
                </span>
              </button>
            ))}
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-medium">Editable review brief</h3>
            <Textarea
              aria-label={`Review brief for ${insight.title}`}
              value={proposal}
              onChange={(e) => setProposal(e.target.value)}
              rows={5}
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              <span className="font-medium">How to check it: </span>
              {insight.validation}
            </p>
            <Button variant="secondary" size="sm" onClick={() => copyToClipboard(brief)}>
              {isCopied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
              {isCopied ? "Copied" : "Copy review brief"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Use this brief in your agent chat to investigate and prepare a concrete change.
            </p>
          </div>
        </div>
      )}
    </article>
  );
}
