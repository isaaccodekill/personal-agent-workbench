import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../config.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as TaskUsageService from "./TaskUsageService.ts";

const dependencies = Layer.mergeAll(
  Sqlite.layerMemory,
  ServerConfig.layerTest(process.cwd(), { prefix: "t3-task-usage-test-" }),
);
it.effect(
  "filters completed turns by date and counts missing usage without fabricating tokens",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const service = yield* TaskUsageService.TaskUsageService;
      yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
        thread_id: "task",
        project_id: "project",
        title: "Task",
        default_provider: "codex",
        runtime_mode: "full-access",
        interaction_mode: "default",
        created_at: "2026-11-12T00:00:00Z",
        updated_at: "2026-11-12T00:00:00Z",
        payload_json: "{}",
      })}`;
      for (const [id, status, completedAt, usage] of [
        [
          "complete",
          "completed",
          "2026-11-12T12:00:00Z",
          {
            usageStatus: "complete",
            usageScope: "main_agent",
            inputTokens: 100,
            outputTokens: 20,
            hasSubagents: false,
          },
        ],
        ["missing", "completed", "2026-11-12T13:00:00Z", undefined],
        ["old", "completed", "2026-11-11T12:00:00Z", undefined],
        ["active", "running", "2026-11-12T12:00:00Z", undefined],
      ] as const) {
        yield* sql`INSERT INTO orchestration_v2_projection_provider_turns ${sql.insert({
          provider_turn_id: id,
          thread_id: "task",
          provider_thread_id: id,
          node_id: id,
          ordinal: 1,
          status,
          completed_at: completedAt,
          payload_json: JSON.stringify({ turnTokenUsage: usage }),
        })}`;
      }
      yield* sql`INSERT INTO orchestration_v2_projection_runs ${sql.insert({
        run_id: "run",
        thread_id: "task",
        ordinal: 1,
        provider: "codex",
        provider_thread_id: "complete",
        status: "completed",
        requested_at: "2026-11-12T12:00:00Z",
        completed_at: "2026-11-12T13:00:00Z",
        payload_json: JSON.stringify({
          userMessageId: "message",
          modelSelection: { model: "test-model" },
        }),
      })}`;
      yield* sql`INSERT INTO orchestration_v2_projection_messages ${sql.insert({
        message_id: "message",
        thread_id: "task",
        run_id: "run",
        role: "user",
        streaming: 0,
        created_at: "2026-11-12T12:00:00Z",
        updated_at: "2026-11-12T12:00:00Z",
        payload_json: JSON.stringify({ text: "Start Docker" }),
      })}`;
      yield* sql`INSERT INTO orchestration_v2_projection_run_attempts ${sql.insert({
        attempt_id: "attempt",
        thread_id: "task",
        run_id: "run",
        attempt_ordinal: 1,
        root_node_id: "node",
        provider: "codex",
        provider_thread_id: "complete",
        status: "completed",
        payload_json: "{}",
      })}`;
      yield* sql`UPDATE orchestration_v2_projection_provider_turns SET run_attempt_id = 'attempt' WHERE provider_turn_id IN ('complete', 'missing')`;
      for (const [id, providerTurnId, ordinal] of [
        ["tool", "complete", 1],
        ["internal", null, 2],
      ] as const) {
        yield* sql`INSERT INTO orchestration_v2_projection_turn_items ${sql.insert({
          turn_item_id: id,
          thread_id: "task",
          run_id: "run",
          provider_turn_id: providerTurnId,
          ordinal,
          type: "command_execution",
          status: "completed",
          updated_at: "2026-11-12T12:01:00Z",
          payload_json: JSON.stringify({
            title: "Start Docker",
            input: "docker compose up -d",
            output: "Started",
            startedAt: "2026-11-12T12:00:00Z",
            completedAt: "2026-11-12T12:01:00Z",
          }),
        })}`;
      }
      const fs = yield* FileSystem.FileSystem;
      const config = yield* ServerConfig.ServerConfig;
      yield* fs.makeDirectory(`${config.baseDir}/shadow`, { recursive: true });
      yield* fs.writeFileString(
        `${config.baseDir}/shadow/task.json`,
        JSON.stringify({
          settings: { enabled: true, model: "test", budget: 1 },
          baseHead: "head",
          spent: 1,
          lastRunId: "run",
          notice: "",
          reviews: [
            {
              id: "review",
              runId: "run",
              createdAt: Date.parse("2026-11-12T13:01:00Z"),
              status: "complete",
              summary: "Fine",
              findings: [],
              inputTokens: 10,
              outputTokens: 5,
              cost: 0.01,
              truncated: false,
              fingerprint: "fp",
            },
          ],
        }),
      );
      const result = yield* service.read({
        since: "2026-11-12T00:00:00Z",
        until: "2026-11-13T00:00:00Z",
      });
      expect(result.tasks).toHaveLength(1);
      expect(result.tasks[0]).toMatchObject({
        mainTurns: 2,
        mainInput: 100,
        mainOutput: 20,
        missingMainTurns: 1,
      });
      expect(result.work).toHaveLength(1);
      expect(result.work[0]).toMatchObject({
        request: "Start Docker",
        model: "test-model",
        providerTurns: 2,
        inputTokens: 100,
        outputTokens: 20,
        usageComplete: false,
        shadowCost: 0.01,
        shadowInput: 10,
      });
      expect(result.work[0]?.tools).toHaveLength(1);
      expect(result.work[0]?.tools[0]).toMatchObject({
        id: "tool",
        durationMs: 60000,
        outputChars: 7,
      });
      expect(result.unlinkedShadowReviews).toBe(0);
      expect((yield* service.read({ since: "bad", until: "bad" }).pipe(Effect.flip)).reason).toBe(
        "invalidWindow",
      );
    }).pipe(
      Effect.provide(
        TaskUsageService.layer.pipe(
          Layer.provideMerge(dependencies),
          Layer.provideMerge(NodeServices.layer),
        ),
      ),
    ),
);
