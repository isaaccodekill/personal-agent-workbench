import * as Schema from "effect/Schema";
import { ThreadId } from "./baseSchemas.ts";

export const TaskUsageInput = Schema.Struct({
  since: Schema.String,
  until: Schema.String,
});
export const TaskUsageRow = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  mainInput: Schema.Number,
  mainOutput: Schema.Number,
  mainTurns: Schema.Number,
  missingMainTurns: Schema.Number,
  shadowInput: Schema.Number,
  shadowOutput: Schema.Number,
  shadowReviews: Schema.Number,
  missingShadowReviews: Schema.Number,
  shadowCost: Schema.Number,
});
export type TaskUsageRow = typeof TaskUsageRow.Type;

export const WorkToolUsage = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  title: Schema.String,
  status: Schema.String,
  durationMs: Schema.NullOr(Schema.Number),
  outputChars: Schema.Number,
  repeated: Schema.Boolean,
  startedAt: Schema.optional(Schema.NullOr(Schema.String)),
  completedAt: Schema.optional(Schema.NullOr(Schema.String)),
});
export type WorkToolUsage = typeof WorkToolUsage.Type;
export const WorkUsageRow = Schema.Struct({
  id: Schema.String,
  threadId: ThreadId,
  threadTitle: Schema.String,
  request: Schema.String,
  model: Schema.String,
  status: Schema.String,
  startedAt: Schema.String,
  durationMs: Schema.NullOr(Schema.Number),
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  usageComplete: Schema.Boolean,
  providerTurns: Schema.Number,
  subagents: Schema.Number,
  tools: Schema.Array(WorkToolUsage),
  shadowReviews: Schema.Number,
  shadowInput: Schema.Number,
  shadowOutput: Schema.Number,
  shadowCost: Schema.Number,
  shadowFindings: Schema.Number,
  shadowDismissed: Schema.Number,
});
export type WorkUsageRow = typeof WorkUsageRow.Type;

export const TaskUsageResult = Schema.Struct({
  tasks: Schema.Array(TaskUsageRow),
  work: Schema.Array(WorkUsageRow),
  partial: Schema.Boolean,
  unlinkedShadowReviews: Schema.Number,
});
