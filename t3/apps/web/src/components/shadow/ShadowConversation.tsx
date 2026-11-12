import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useContext, useState } from "react";
import type { ScopedThreadRef, ShadowFinding } from "@t3tools/contracts";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { ShieldCheckIcon, ChevronDownIcon } from "lucide-react";
import { shadowEnvironment } from "../../state/shadow";
import { Button } from "../ui/button";

export function ShadowConversation({
  threadRef,
  working,
  onSend,
  onDiscuss,
}: {
  threadRef: ScopedThreadRef;
  working: boolean;
  onSend: (text: string) => Promise<void>;
  onDiscuss: (finding: typeof ShadowFinding.Type) => void;
}) {
  const registry = useContext(RegistryContext);
  const result = useAtomValue(
    shadowEnvironment.events({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
  );
  const allowed = useAtomValue(shadowEnvironment.review.permissionAtom(threadRef.environmentId));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const doc = AsyncResult.isSuccess(result) ? result.value : null;
  if (!doc)
    return (
      <div className="chat-content-lane py-3 text-xs text-muted-foreground" role="status">
        {AsyncResult.isFailure(result)
          ? "Shadow is unavailable. Reconnect to the environment to retry."
          : "Shadow review is connecting…"}
      </div>
    );
  const running = doc.reviews.some((r) => r.status === "reviewing");
  const run = async (action: () => Promise<void>) => {
    setPending(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update Shadow.");
    }
    setPending(false);
  };
  const configure = async (enabled: boolean) => {
    const response = await runAtomCommand(
      registry,
      shadowEnvironment.configure,
      { environmentId: threadRef.environmentId, input: { threadId: threadRef.threadId, enabled } },
      { reportFailure: false },
    );
    if (response._tag === "Failure") throw squashAtomCommandFailure(response);
  };
  const action = (kind: "review" | "cancel") =>
    run(async () => {
      const response = await runAtomCommand(
        registry,
        shadowEnvironment[kind],
        { environmentId: threadRef.environmentId, input: { threadId: threadRef.threadId } },
        { reportFailure: false },
      );
      if (response._tag === "Failure") throw squashAtomCommandFailure(response);
    });
  const reviews = expanded ? doc.reviews : doc.reviews.slice(-1);
  return (
    <section className="chat-content-lane py-4" aria-label="Shadow review">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <ShieldCheckIcon className="size-4 text-muted-foreground" />
        <span className="font-medium">Shadow</span>
        <span className="text-muted-foreground" role="status">
          {running
            ? "Reviewing changes…"
            : doc.settings.enabled
              ? working
                ? "Waiting for work to finish"
                : "Watching for completed work"
              : "Off"}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            disabled={!allowed || pending}
            onClick={() => void run(() => configure(!doc.settings.enabled))}
          >
            {doc.settings.enabled ? "Pause" : "Enable"}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={!allowed || pending || (!running && working)}
            onClick={() => void action(running ? "cancel" : "review")}
          >
            {running ? "Stop review" : "Review now"}
          </Button>
        </div>
      </div>
      {doc.notice && (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          {doc.notice}
        </p>
      )}
      {doc.reviews.length > 1 && (
        <div className="mt-2">
          <Button variant="ghost" size="xs" onClick={() => setExpanded(!expanded)}>
            <ChevronDownIcon />
            {expanded ? "Hide earlier reviews" : `${doc.reviews.length - 1} earlier reviews`}
          </Button>
        </div>
      )}
      {reviews.map((review) => (
        <article key={review.id} className="mt-3 rounded-xl border border-border/70 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {review.status === "complete"
                ? `Review complete · ${review.findings.filter((f) => !f.dismissed).length} findings`
                : review.status === "reviewing"
                  ? "Reviewing snapshot"
                  : review.status === "cancelled"
                    ? "Review stopped"
                    : "Review failed"}
            </span>
            <span>
              {new Date(review.createdAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
          <p className="mt-2 whitespace-pre-wrap">{review.summary}</p>
          {review.truncated && (
            <p className="mt-2 text-xs text-muted-foreground">
              Partial coverage: this change exceeded the snapshot limit or included skipped files.
            </p>
          )}
          {review.findings.map((finding) => (
            <div
              key={finding.id}
              className={`mt-3 border-t border-border/60 pt-3 ${finding.dismissed ? "opacity-50" : ""}`}
            >
              <div className="text-xs text-muted-foreground">
                {finding.severity} · {finding.location}
              </div>
              <p className="mt-1 font-medium">{finding.title}</p>
              {!finding.dismissed && (
                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{finding.detail}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-1">
                {!finding.dismissed && (
                  <>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={!allowed || pending || working || running}
                      onClick={() =>
                        void run(() =>
                          onSend(
                            `Shadow review finding (${finding.location}): ${finding.title}\n${finding.detail}\nCheck whether this finding still applies to the current code. If valid, fix it and verify the change.`,
                          ),
                        )
                      }
                    >
                      Ask agent to fix
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => onDiscuss(finding)}>
                      Discuss
                    </Button>
                  </>
                )}
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={!allowed || pending}
                  onClick={() =>
                    void run(async () => {
                      const response = await runAtomCommand(
                        registry,
                        shadowEnvironment.dismiss,
                        {
                          environmentId: threadRef.environmentId,
                          input: {
                            threadId: threadRef.threadId,
                            reviewId: review.id,
                            findingId: finding.id,
                          },
                        },
                        { reportFailure: false },
                      );
                      if (response._tag === "Failure") throw squashAtomCommandFailure(response);
                    })
                  }
                >
                  {finding.dismissed ? "Restore" : "Dismiss"}
                </Button>
              </div>
            </div>
          ))}
          {review.status === "complete" && (
            <p className="mt-3 text-xs text-muted-foreground">
              {review.inputTokens.toLocaleString()} input · {review.outputTokens.toLocaleString()}{" "}
              output tokens
            </p>
          )}
        </article>
      ))}
      {error && (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
