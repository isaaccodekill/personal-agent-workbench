import * as ServerSettings from "../serverSettings.ts";
import * as PubSub from "effect/PubSub";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as FileSystem from "effect/FileSystem";
import * as Deferred from "effect/Deferred";
import * as Fiber from "effect/Fiber";
import { ThreadId, type OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ServerConfig from "../config.ts";
import * as ShadowService from "./ShadowService.ts";
import * as ShadowReviewer from "./ShadowReviewer.ts";

const threadId = ThreadId.make("shadow-test");
const projection = {
  thread: { providerInstanceId: "acpRegistry_omp", projectId: "test", worktreePath: null },
  messages: [],
  runs: [],
} as unknown as OrchestrationV2ThreadProjection;
const project = { workspaceRoot: process.cwd() } as ProjectStore.ProjectRow;
const dependencies = Layer.mergeAll(
  Layer.mock(Orchestrator.OrchestratorV2)({
    getThreadProjection: () => Effect.succeed(projection),
    streamDomainEvents: Stream.empty,
  }),
  Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedSome(project) }),
  ServerSettings.ServerSettingsService.layerTest(),
  ServerConfig.layerTest(process.cwd(), { prefix: "t3-shadow-test-" }),
);

it.effect(
  "reserves spend, cancels a running reviewer, and keeps its reservation across retries",
  () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const interrupted = yield* Deferred.make<void>();
      const fake = Layer.succeed(ShadowReviewer.ShadowReviewer, {
        snapshot: () =>
          Effect.succeed({
            source: "diff sample",
            head: "abc",
            fingerprint: "123",
            truncated: false,
          }),
        run: () =>
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Effect.never),
            Effect.onInterrupt(() => Deferred.succeed(interrupted, undefined)),
          ),
      });
      yield* Effect.gen(function* () {
        const service = yield* ShadowService.ShadowService;
        const current = yield* service.read(threadId);
        const policy = yield* ServerSettings.ServerSettingsService;
        yield* policy.updateSettings({ shadowReviewBudget: 0.25 });
        yield* service.configure({ threadId, enabled: current.settings.enabled });
        const running = yield* service.review(threadId);
        expect(running.reviews.at(-1)?.status).toBe("reviewing");
        expect(running.spent).toBe(0.25);
        yield* Deferred.await(started);
        expect((yield* service.review(threadId)).reviews.length).toBe(1);
        const cancelled = yield* service.cancel(threadId);
        yield* Deferred.await(interrupted);
        expect(cancelled.reviews.at(-1)?.status).toBe("cancelled");
        expect(cancelled.spent).toBe(0.25);
        expect((yield* service.review(threadId).pipe(Effect.flip)).message).toContain("allowance");
      }).pipe(
        Effect.provide(
          ShadowService.layer.pipe(Layer.provide(fake), Layer.provideMerge(dependencies)),
        ),
      );
    }).pipe(
      Effect.provideService(
        SecureRandom.SecureRandom,
        SecureRandom.make((size) => new Uint8Array(size).fill(8)),
      ),
      Effect.provide(NodeServices.layer),
    ),
);

it.effect(
  "persists completed findings and usage, dismisses/restores, and skips unchanged snapshots",
  () =>
    Effect.gen(function* () {
      const release = yield* Deferred.make<void>();
      let receivedSkill = "";
      let receivedPrompt = "";
      const fake = Layer.succeed(ShadowReviewer.ShadowReviewer, {
        snapshot: () =>
          Effect.succeed({
            source: "diff sample",
            head: "abc",
            fingerprint: "123",
            truncated: false,
          }),
        run: (input) =>
          Effect.sync(() => {
            receivedSkill = input.skill;
            receivedPrompt = input.prompt;
          }).pipe(
            Effect.andThen(Deferred.await(release)),
            Effect.as({
              text: '{"summary":"One issue","findings":[{"severity":"concern","title":"Check owner","detail":"Missing ownership check","location":"api.ts:4"}]}',
              inputTokens: 400,
              outputTokens: 50,
              cost: 0.002,
            }),
          ),
      });
      yield* Effect.gen(function* () {
        const service = yield* ShadowService.ShadowService;
        const config = yield* ServerConfig.ServerConfig;
        const fs = yield* FileSystem.FileSystem;
        const policy = yield* ServerSettings.ServerSettingsService;
        yield* policy.updateSettings({ shadowReviewSkill: "Focus on ownership boundaries." });
        const initial = yield* service.review(threadId);
        const completed = yield* service.subscribe(threadId).pipe(
          Stream.filter((d) => d.reviews.at(-1)?.status === "complete"),
          Stream.take(1),
          Stream.runCollect,
          Effect.forkChild,
        );
        yield* Deferred.succeed(release, undefined);
        const results = yield* Fiber.join(completed);
        const doc = results[0]!;
        expect(receivedSkill).toBe("Focus on ownership boundaries.");
        const reviewInput = JSON.parse(receivedPrompt);
        expect(reviewInput.repositoryPath).toBe(project.workspaceRoot);
        expect(reviewInput.reviewBrief.originalRequest).toBeNull();
        expect(reviewInput.conversationArchive.path).toContain("conversation.jsonl");
        expect(doc.spent).toBeCloseTo(0.002);
        expect(doc.reviews[0]?.inputTokens).toBe(400);
        const finding = doc.reviews[0]!.findings[0]!;
        const input = { threadId, reviewId: initial.reviews[0]!.id, findingId: finding.id };
        expect((yield* service.dismiss(input)).reviews[0]?.findings[0]?.dismissed).toBe(true);
        expect((yield* service.dismiss(input)).reviews[0]?.findings[0]?.dismissed).toBe(false);
        const unchanged = yield* service.review(threadId);
        expect(unchanged.reviews.length).toBe(1);
        expect(unchanged.notice).toContain("No model call");
        expect(yield* fs.exists(`${config.baseDir}/shadow/shadow-test.json`)).toBe(true);
      }).pipe(
        Effect.provide(
          ShadowService.layer.pipe(Layer.provide(fake), Layer.provideMerge(dependencies)),
        ),
      );
    }).pipe(
      Effect.provideService(
        SecureRandom.SecureRandom,
        SecureRandom.make((size) => new Uint8Array(size).fill(8)),
      ),
      Effect.provide(NodeServices.layer),
    ),
);

it.effect("reviews a completion on the server without a connected chat view", () =>
  Effect.gen(function* () {
    const events = yield* PubSub.unbounded<OrchestrationV2DomainEvent>();
    const subscription = yield* PubSub.subscribe(events);
    const started = yield* Deferred.make<void>();
    const fake = Layer.succeed(ShadowReviewer.ShadowReviewer, {
      snapshot: () =>
        Effect.succeed({
          source: "diff sample",
          head: "abc",
          fingerprint: "123",
          truncated: false,
        }),
      run: () => Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)),
    });
    const eventSource = Layer.mock(Orchestrator.OrchestratorV2)({
      getThreadProjection: () => Effect.succeed(projection),
      streamDomainEvents: Stream.fromSubscription(subscription),
    });
    yield* Effect.gen(function* () {
      const service = yield* ShadowService.ShadowService;
      yield* service.configure({ threadId, enabled: true });
      yield* PubSub.publish(events, {
        type: "run.updated",
        threadId,
        payload: { id: "finished-run", status: "completed" },
      } as unknown as OrchestrationV2DomainEvent);
      yield* Deferred.await(started);
      expect((yield* service.read(threadId)).reviews[0]?.status).toBe("reviewing");
      yield* service.configure({ threadId, enabled: false });
      expect((yield* service.read(threadId)).reviews[0]?.status).toBe("cancelled");
    }).pipe(
      Effect.provide(
        ShadowService.layer.pipe(
          Layer.provide(fake),
          Layer.provide(eventSource),
          Layer.provideMerge(dependencies),
        ),
      ),
    );
  }).pipe(
    Effect.provideService(
      SecureRandom.SecureRandom,
      SecureRandom.make((size) => new Uint8Array(size).fill(8)),
    ),
    Effect.provide(NodeServices.layer),
  ),
);
