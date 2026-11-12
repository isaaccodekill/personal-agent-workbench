import {
  ShadowDocument,
  TaskUsageResult,
  ThreadId,
  TurnTokenUsage,
  UsageReadError,
  type TaskUsageInput,
  type TaskUsageRow,
  type WorkUsageRow,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../config.ts";
import {
  makeWorkRow,
  summarizeWorkTools,
  type WorkRunRecord,
  type WorkToolRecord,
} from "./workUsage.ts";
import { addMainUsage } from "./taskUsageTotals.ts";

const isUsageReadError = Schema.is(UsageReadError);
const decodeTurnUsage = Schema.decodeUnknownEffect(Schema.fromJsonString(TurnTokenUsage));
const decodeShadowDocument = Schema.decodeUnknownEffect(Schema.fromJsonString(ShadowDocument));

export class TaskUsageService extends Context.Service<
  TaskUsageService,
  {
    readonly read: (
      input: typeof TaskUsageInput.Type,
    ) => Effect.Effect<typeof TaskUsageResult.Type, UsageReadError>;
  }
>()("t3/usage/TaskUsageService") {}

export const layer = Layer.effect(
  TaskUsageService,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = yield* ServerConfig.ServerConfig;
    const read = Effect.fn("TaskUsageService.read")(
      function* (input: typeof TaskUsageInput.Type) {
        const since = Date.parse(input.since);
        const until = Date.parse(input.until);
        if (
          !Number.isFinite(since) ||
          !Number.isFinite(until) ||
          since >= until ||
          until - since > 93 * 86400000
        )
          return yield* new UsageReadError({
            reason: "invalidWindow",
            detail: "Choose a usage period of up to 93 days.",
          });
        const threads = yield* sql<{
          thread_id: string;
          title: string;
        }>`SELECT thread_id, title FROM orchestration_v2_projection_threads WHERE deleted_at IS NULL`;
        const tasks = new Map<string, TaskUsageRow>(
          threads.map((t) => [
            t.thread_id,
            {
              threadId: ThreadId.make(t.thread_id),
              title: t.title,
              mainInput: 0,
              mainOutput: 0,
              mainTurns: 0,
              missingMainTurns: 0,
              shadowInput: 0,
              shadowOutput: 0,
              shadowReviews: 0,
              missingShadowReviews: 0,
              shadowCost: 0,
            },
          ]),
        );
        const turns = yield* sql<{ thread_id: string; usage: string | null }>`
      SELECT thread_id, json_extract(payload_json, '$.turnTokenUsage') AS usage
      FROM orchestration_v2_projection_provider_turns
      WHERE julianday(COALESCE(completed_at, started_at)) >= julianday(${input.since})
        AND julianday(COALESCE(completed_at, started_at)) < julianday(${input.until})
        AND status NOT IN ('pending', 'running')`;
        let partial = false;
        for (const turn of turns) {
          const row = tasks.get(turn.thread_id);
          if (!row) continue;
          const usage = turn.usage
            ? yield* decodeTurnUsage(turn.usage).pipe(Effect.orElseSucceed(() => undefined))
            : undefined;
          tasks.set(turn.thread_id, addMainUsage(row, usage));
        }
        const runs = yield* sql<WorkRunRecord>`
          SELECT r.run_id AS id, r.thread_id AS threadId, t.title AS threadTitle,
            json_extract(m.payload_json, '$.text') AS request,
            json_extract(r.payload_json, '$.modelSelection.model') AS model,
            r.status, COALESCE(json_extract(r.payload_json, '$.startedAt'), r.requested_at) AS startedAt,
            r.completed_at AS completedAt,
            (SELECT count(*) FROM orchestration_v2_projection_subagents s WHERE s.run_id = r.run_id) AS subagents
          FROM orchestration_v2_projection_runs r
          JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id AND t.deleted_at IS NULL
          LEFT JOIN orchestration_v2_projection_messages m ON m.message_id = json_extract(r.payload_json, '$.userMessageId') AND m.thread_id = r.thread_id
          WHERE julianday(COALESCE(r.completed_at, r.requested_at)) >= julianday(${input.since})
            AND julianday(COALESCE(r.completed_at, r.requested_at)) < julianday(${input.until})
          ORDER BY r.requested_at DESC LIMIT 1001`;
        const work = new Map<string, WorkUsageRow>(
          runs.slice(0, 1000).map((r) => [r.id, makeWorkRow(r)]),
        );
        partial ||= runs.length > 1000;
        if (work.size > 0) {
          const runIds = [...work.keys()];
          const attributed = yield* sql<{ runId: string; usage: string | null }>`
            SELECT COALESCE(a.run_id, n.run_id) AS runId, json_extract(p.payload_json, '$.turnTokenUsage') AS usage
            FROM orchestration_v2_projection_provider_turns p
            LEFT JOIN orchestration_v2_projection_run_attempts a ON a.attempt_id = p.run_attempt_id
            LEFT JOIN orchestration_v2_projection_nodes n ON n.node_id = p.node_id
            WHERE COALESCE(a.run_id, n.run_id) IN ${sql.in(runIds)} AND p.status NOT IN ('pending', 'running')`;
          for (const turn of attributed) {
            const current = work.get(turn.runId);
            if (!current) continue;
            const usage = turn.usage
              ? yield* decodeTurnUsage(turn.usage).pipe(Effect.orElseSucceed(() => undefined))
              : undefined;
            work.set(turn.runId, {
              ...current,
              inputTokens: current.inputTokens + (usage?.inputTokens ?? 0),
              outputTokens: current.outputTokens + (usage?.outputTokens ?? 0),
              usageComplete:
                (current.providerTurns === 0 || current.usageComplete) &&
                usage?.usageStatus === "complete" &&
                !usage.hasSubagents,
              providerTurns: current.providerTurns + 1,
            });
          }
          const toolRecords = yield* sql<WorkToolRecord>`
            SELECT turn_item_id AS id, run_id AS runId,
              COALESCE(json_extract(payload_json, '$.toolName'), type) AS name,
              json_extract(payload_json, '$.title') AS title, status,
              json_extract(payload_json, '$.startedAt') AS startedAt,
              json_extract(payload_json, '$.completedAt') AS completedAt,
              length(COALESCE(json_extract(payload_json, '$.output'), json_extract(payload_json, '$.diffStr'), '')) AS outputChars,
              json_extract(payload_json, '$.input') AS input
            FROM orchestration_v2_projection_turn_items
            WHERE ${sql.in("run_id", runIds)} AND provider_turn_id IS NOT NULL
              AND type IN ('command_execution', 'dynamic_tool', 'file_change', 'file_search', 'web_search', 'mcp_tool_call')
            ORDER BY run_id, ordinal LIMIT 20001`;
          partial ||= toolRecords.length > 20000;
          const grouped = new Map<string, WorkToolRecord[]>();
          for (const tool of toolRecords.slice(0, 20000)) {
            const group = grouped.get(tool.runId) ?? [];
            group.push(tool);
            grouped.set(tool.runId, group);
          }
          for (const [runId, group] of grouped) {
            const row = work.get(runId);
            if (row) work.set(runId, { ...row, tools: summarizeWorkTools(group) });
          }
        }
        let unlinkedShadowReviews = 0;
        const root = path.join(config.baseDir, "shadow");
        const files = (yield* fs.exists(root)) ? yield* fs.readDirectory(root) : [];
        for (const file of files) {
          if (!file.endsWith(".json") || file === "review-config.json") continue;
          const id = yield* Effect.try({
            try: () => decodeURIComponent(file.slice(0, -5)),
            catch: () =>
              new UsageReadError({ reason: "scanFailed", detail: "Invalid saved task filename." }),
          }).pipe(Effect.orElseSucceed(() => null));
          if (id === null) {
            partial = true;
            continue;
          }
          const row = tasks.get(id);
          if (!row) continue;
          const doc = yield* fs.readFileString(path.join(root, file)).pipe(
            Effect.flatMap(decodeShadowDocument),
            Effect.orElseSucceed(() => null),
          );
          if (!doc) {
            partial = true;
            continue;
          }
          for (const review of doc.reviews) {
            if (review.createdAt < since || review.createdAt >= until) continue;
            if (review.status !== "complete") {
              tasks.set(id, {
                ...tasks.get(id)!,
                missingShadowReviews: tasks.get(id)!.missingShadowReviews + 1,
              });
              continue;
            }
            const linked = work.get(review.runId);
            if (linked)
              work.set(review.runId, {
                ...linked,
                shadowReviews: linked.shadowReviews + 1,
                shadowInput: linked.shadowInput + review.inputTokens,
                shadowOutput: linked.shadowOutput + review.outputTokens,
                shadowCost: linked.shadowCost + review.cost,
                shadowFindings: linked.shadowFindings + review.findings.length,
                shadowDismissed:
                  linked.shadowDismissed + review.findings.filter((f) => f.dismissed).length,
              });
            else unlinkedShadowReviews++;
            const current = tasks.get(id)!;
            tasks.set(id, {
              ...current,
              shadowReviews: current.shadowReviews + 1,
              shadowInput: current.shadowInput + review.inputTokens,
              shadowOutput: current.shadowOutput + review.outputTokens,
              shadowCost: current.shadowCost + review.cost,
            });
          }
        }
        return {
          tasks: [...tasks.values()].filter(
            (t) => t.mainTurns + t.shadowReviews + t.missingShadowReviews > 0,
          ),
          work: [...work.values()],
          partial,
          unlinkedShadowReviews,
        };
      },
      Effect.mapError((cause) =>
        isUsageReadError(cause)
          ? cause
          : new UsageReadError({
              reason: "scanFailed",
              detail: "Could not read saved task usage.",
              cause,
            }),
      ),
    );
    return TaskUsageService.of({ read });
  }),
);
