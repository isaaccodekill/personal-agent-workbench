import * as Schema from "effect/Schema";
import { ThreadId } from "./baseSchemas.ts";

export const DEFAULT_SHADOW_REVIEW_SKILL =
  "---\nname: shadow-review\ndescription: Review a bounded change snapshot after the main agent completes work, emphasizing actionable defects and inefficient agent processes.\n---\n\n# Review priorities\n\n- Prioritize correctness, security boundaries, data loss, and regressions in the changed behavior.\n- Flag unnecessary model calls, repeated context loading, unbounded retries, or duplicated work when the supplied code demonstrates avoidable token or latency costs.\n- For each finding, give a concrete trigger, consequence, and smallest useful correction. Distinguish observed evidence from missing context.\n- Check existing guards and intent before reporting an issue. Do not infer that a safeguard is absent merely because it falls outside the snapshot.\n- Skip cosmetic preferences and speculative refactors. A clean result is valid; do not fill a quota.\n- Explain limited coverage when needed. Start with the brief and diff; selectively read relevant repository files and earlier messages to resolve uncertainty. Verify the implementation report independently. Do not claim to have run tests; only report test results as claims unless supported by supplied evidence.\n";

export const ShadowSettings = Schema.Struct({
  enabled: Schema.Boolean,
  model: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  budget: Schema.Number.check(Schema.isBetween({ minimum: 0.05, maximum: 20 })),
});
export const ShadowFinding = Schema.Struct({
  id: Schema.String,
  severity: Schema.Literals(["concern", "blocker", "nit"]),
  title: Schema.String,
  detail: Schema.String,
  location: Schema.String,
  dismissed: Schema.Boolean,
});
export const ShadowReview = Schema.Struct({
  id: Schema.String,
  runId: Schema.String,
  createdAt: Schema.Number,
  status: Schema.Literals(["reviewing", "complete", "failed", "cancelled"]),
  summary: Schema.String,
  findings: Schema.Array(ShadowFinding),
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cost: Schema.Number,
  truncated: Schema.Boolean,
  fingerprint: Schema.String,
});
export const ShadowDocument = Schema.Struct({
  settings: ShadowSettings,
  baseHead: Schema.String,
  spent: Schema.Number,
  lastRunId: Schema.String,
  notice: Schema.String,
  reviews: Schema.Array(ShadowReview),
});
export type ShadowDocument = typeof ShadowDocument.Type;
export type ShadowReview = typeof ShadowReview.Type;
export const ShadowThreadInput = Schema.Struct({ threadId: ThreadId });
export const ShadowConfigureInput = Schema.Struct({ threadId: ThreadId, enabled: Schema.Boolean });
export const ShadowDismissInput = Schema.Struct({
  threadId: ThreadId,
  reviewId: Schema.String,
  findingId: Schema.String,
});
export class ShadowError extends Schema.TaggedError<ShadowError>()("ShadowError", {
  message: Schema.String,
}) {}
