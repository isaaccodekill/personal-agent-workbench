import * as ServerSettings from "../serverSettings.ts";
import * as ShadowReviewer from "./ShadowReviewer.ts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Clock from "effect/Clock";
import * as Fiber from "effect/Fiber";
import {
  ShadowDocument,
  ShadowError,
  type ShadowConfigureInput,
  type ShadowDismissInput,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import * as ServerConfig from "../config.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { parseReview, reviewFingerprint } from "./review.ts";
import { buildReviewContext } from "./brief.ts";

type Result = Effect.Effect<ShadowDocument, ShadowError>;
export class ShadowService extends Context.Service<
  ShadowService,
  {
    readonly read: (id: ThreadId) => Result;
    readonly configure: (input: typeof ShadowConfigureInput.Type) => Result;
    readonly review: (id: ThreadId) => Result;
    readonly cancel: (id: ThreadId) => Result;
    readonly dismiss: (input: typeof ShadowDismissInput.Type) => Result;
    readonly subscribe: (id: ThreadId) => Stream.Stream<ShadowDocument, ShadowError>;
  }
>()("t3/shadow/ShadowService") {}

const empty: ShadowDocument = {
  settings: { enabled: false, model: "openai-codex/gpt-6-luna", budget: 1 },
  baseHead: "",
  spent: 0,
  lastRunId: "",
  notice: "",
  reviews: [],
};
const decodeDocument = Schema.decodeEffect(Schema.fromJsonString(ShadowDocument));
const encodeDocument = Schema.encodeEffect(Schema.fromJsonString(ShadowDocument));
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const isShadowError = Schema.is(ShadowError);
const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const reviewer = yield* ShadowReviewer.ShadowReviewer;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const scope = yield* Effect.scope;
  const random = yield* SecureRandom.SecureRandom;
  const lock = yield* Semaphore.make(1);
  const changes = yield* PubSub.unbounded<{ id: ThreadId; document: ShadowDocument }>();
  const active = new Map<
    ThreadId,
    { fiber?: Fiber.Fiber<ShadowDocument, ShadowError>; cancelled: boolean; reviewId: string }
  >();
  const root = path.join(config.baseDir, "shadow");
  const file = (id: ThreadId) => path.join(root, `${encodeURIComponent(id)}.json`);
  const fail = () => new ShadowError({ message: "Could not load or save the shadow review." });
  const read = Effect.fn("ShadowService.read")(function* (id: ThreadId) {
    const policy = yield* serverSettings.getSettings;
    const doc = (yield* fs.exists(file(id)))
      ? yield* decodeDocument(yield* fs.readFileString(file(id)))
      : empty;
    return {
      ...doc,
      settings: {
        enabled: doc.settings.enabled,
        model: policy.shadowReviewModel,
        budget: policy.shadowReviewBudget,
      },
      reviews: doc.reviews.map((r) =>
        r.status === "reviewing" && active.get(id)?.reviewId !== r.id
          ? {
              ...r,
              status: "cancelled" as const,
              summary:
                "Review interrupted by a server restart. Review again when ready; its spending allowance remains reserved.",
            }
          : r,
      ),
    };
  }, Effect.mapError(fail));
  const mutate = Effect.fn("ShadowService.mutate")(
    (id: ThreadId, update: (doc: ShadowDocument) => ShadowDocument) =>
      lock
        .withPermits(1)(
          Effect.gen(function* () {
            const doc = update(yield* read(id));
            yield* fs.makeDirectory(root, { recursive: true });
            yield* fs.writeFileString(`${file(id)}.tmp`, yield* encodeDocument(doc));
            yield* fs.rename(`${file(id)}.tmp`, file(id));
            yield* PubSub.publish(changes, { id, document: doc });
            return doc;
          }),
        )
        .pipe(Effect.mapError(fail)),
  );
  const workspace = Effect.fn("ShadowService.workspace")(
    function* (id: ThreadId) {
      const projection = yield* orchestrator.getThreadProjection(id);
      const project = yield* projects.get(projection.thread.projectId);
      if (Option.isNone(project))
        return yield* new ShadowError({ message: "This chat's project is unavailable." });
      if (!String(projection.thread.providerInstanceId).includes("omp"))
        return yield* new ShadowError({ message: "Shadow V1 is available for OMP chats." });
      return { projection, cwd: projection.thread.worktreePath ?? project.value.workspaceRoot };
    },
    Effect.mapError(
      () => new ShadowError({ message: "Shadow needs an OMP chat with an available project." }),
    ),
  );
  const configure = Effect.fn("ShadowService.configure")(function* (
    input: typeof ShadowConfigureInput.Type,
  ) {
    const { cwd } = yield* workspace(input.threadId);
    const current = yield* read(input.threadId);
    const baseHead = current.baseHead || (yield* reviewer.snapshot(cwd, "")).head;
    if (!input.enabled) yield* cancel(input.threadId);
    return yield* mutate(input.threadId, (doc) => ({
      ...doc,
      settings: { ...doc.settings, enabled: input.enabled },
      baseHead,
      notice: "",
    }));
  });
  const cancel = Effect.fn("ShadowService.cancel")(function* (id: ThreadId) {
    const work = active.get(id);
    if (work) {
      work.cancelled = true;
      if (work.fiber) yield* Fiber.interrupt(work.fiber);
    }
    return yield* mutate(id, (doc) => ({
      ...doc,
      notice: "Review stopped. Automatic review remains unchanged.",
      reviews: doc.reviews.map((r) =>
        r.status === "reviewing"
          ? {
              ...r,
              status: "cancelled",
              summary: "Stopped by you. Allowance reserved because final usage may be unavailable.",
            }
          : r,
      ),
    }));
  });
  const review = Effect.fn("ShadowService.review")(function* (id: ThreadId) {
    if (active.has(id)) return yield* read(id);
    const reviewId = yield* random.uuidV4();
    const running: {
      fiber?: Fiber.Fiber<ShadowDocument, ShadowError>;
      cancelled: boolean;
      reviewId: string;
    } = { reviewId, cancelled: false };
    if (active.has(id)) return yield* read(id);
    active.set(id, running);
    const prepare = Effect.gen(function* () {
      const { projection, cwd } = yield* workspace(id);
      if (
        projection.runs.some((r) =>
          ["preparing", "starting", "running", "queued", "waiting"].includes(r.status),
        )
      )
        return yield* new ShadowError({
          message: "Wait for the main agent to finish before reviewing.",
        });
      const doc = yield* read(id);
      const allowance = Math.min(0.25, doc.settings.budget - doc.spent);
      if (allowance < 0.01)
        return yield* new ShadowError({
          message:
            "Shadow's allowance is used up. Adjust it in Settings → Threads → Shadow agent to review again.",
        });
      const policy = yield* serverSettings.getSettings;
      const snapshot = yield* reviewer.snapshot(cwd, doc.baseHead);
      const context = buildReviewContext(projection.messages);
      const fingerprint = reviewFingerprint(
        snapshot.fingerprint,
        context.transcript,
        policy.shadowReviewSkill,
      );
      const runId = projection.runs.at(-1)?.id ?? "manual";
      if (
        !snapshot.source.trim() ||
        doc.reviews.some((r) => r.status === "complete" && r.fingerprint === fingerprint)
      ) {
        return yield* mutate(id, (d) => ({
          ...d,
          lastRunId: runId,
          notice: "No new code or review context to inspect. No model call used.",
        }));
      }
      const configPath = path.join(root, "review-config.json");
      yield* fs.makeDirectory(root, { recursive: true });
      yield* fs.writeFileString(
        configPath,
        yield* encodeJson({
          advisor: { enabled: false },
          providers: { cacheWarming: "off" },
          mcp: { enableProjectConfig: false },
          autoResume: false,
        }),
      );
      const archivePath = path.join(
        root,
        `${encodeURIComponent(id)}-${reviewId}-conversation.jsonl`,
      );
      yield* fs.writeFileString(archivePath, context.transcript, { mode: 0o600 });
      const prompt = yield* encodeJson({
        reviewBrief: context.brief,
        repositoryPath: cwd,
        conversationArchive: {
          path: archivePath,
          format:
            "JSONL, one visible message per line with messageId, role, and text. Search for relevant terms, then read only matching context. No private reasoning or tool traces.",
        },
        truncated: snapshot.truncated,
        workspaceChanges: snapshot.source,
      });
      const createdAt = yield* Clock.currentTimeMillis;
      const next = yield* mutate(id, (d) => ({
        ...d,
        baseHead: d.baseHead || snapshot.head,
        lastRunId: runId,
        spent: d.spent + allowance,
        notice: "",
        reviews: [
          ...d.reviews,
          {
            id: reviewId,
            runId,
            createdAt,
            status: "reviewing",
            summary:
              "Reviewing your objective and changes; checking relevant code and conversation context…",
            findings: [],
            inputTokens: 0,
            outputTokens: 0,
            cost: 0,
            truncated: snapshot.truncated,
            fingerprint,
          },
        ],
      }));
      const work = Effect.gen(function* () {
        const result = yield* reviewer.run({
          cwd: root,
          configPath,
          model: doc.settings.model,
          skill: policy.shadowReviewSkill,
          prompt,
          budget: allowance,
        });
        const parsed = yield* Effect.try({
          try: () => parseReview(result.text),
          catch: () =>
            new ShadowError({
              message: "OMP returned an invalid review. No findings were accepted.",
            }),
        });
        return yield* mutate(id, (d) => ({
          ...d,
          spent: Math.max(0, d.spent - allowance + result.cost),
          reviews: d.reviews.map((r) =>
            r.id === reviewId && r.status === "reviewing"
              ? {
                  ...r,
                  status: "complete",
                  summary: parsed.summary,
                  findings: parsed.findings.map((f, i) => ({
                    ...f,
                    id: `${reviewId}:${i}`,
                    dismissed: false,
                  })),
                  inputTokens: result.inputTokens,
                  outputTokens: result.outputTokens,
                  cost: result.cost,
                }
              : r,
          ),
        }));
      }).pipe(
        Effect.catch((error) =>
          mutate(id, (d) => ({
            ...d,
            reviews: d.reviews.map((r) =>
              r.id === reviewId && r.status === "reviewing"
                ? {
                    ...r,
                    status: running.cancelled ? "cancelled" : "failed",
                    summary: running.cancelled
                      ? "Review stopped. Its spending allowance remains reserved."
                      : `${error.message} Its spending allowance remains reserved.`,
                  }
                : r,
            ),
          })),
        ),
        Effect.onInterrupt(() =>
          mutate(id, (d) => ({
            ...d,
            reviews: d.reviews.map((r) =>
              r.id === reviewId && r.status === "reviewing"
                ? {
                    ...r,
                    status: "cancelled",
                    summary: "Review interrupted. Its allowance remains reserved.",
                  }
                : r,
            ),
          })).pipe(Effect.ignore),
        ),
        Effect.ensuring(fs.remove(archivePath).pipe(Effect.ignore)),
        Effect.ensuring(Effect.sync(() => active.delete(id))),
      );
      if (running.cancelled) {
        yield* fs.remove(archivePath).pipe(Effect.ignore);
        active.delete(id);
        return yield* cancel(id);
      }
      running.fiber = yield* Effect.forkIn(work, scope);
      return next;
    });
    return yield* prepare.pipe(
      Effect.tapError(() => Effect.sync(() => active.delete(id))),
      Effect.tap((doc) =>
        Effect.sync(() => {
          if (!doc.reviews.some((r) => r.status === "reviewing")) active.delete(id);
        }),
      ),
      Effect.mapError((e) => (isShadowError(e) ? e : fail())),
    );
  });
  const dismiss = Effect.fn("ShadowService.dismiss")((input: typeof ShadowDismissInput.Type) =>
    mutate(input.threadId, (d) => ({
      ...d,
      reviews: d.reviews.map((r) =>
        r.id === input.reviewId
          ? {
              ...r,
              findings: r.findings.map((f) =>
                f.id === input.findingId ? { ...f, dismissed: !f.dismissed } : f,
              ),
            }
          : r,
      ),
    })),
  );
  yield* orchestrator.streamDomainEvents.pipe(
    Stream.filter((e) => e.type === "run.updated" && e.payload.status === "completed"),
    Stream.runForEach((e) =>
      Effect.gen(function* () {
        const doc = yield* read(e.threadId);
        if (
          doc.settings.enabled &&
          doc.lastRunId !== (e.type === "run.updated" ? e.payload.id : "") &&
          !active.has(e.threadId)
        )
          yield* review(e.threadId);
      }).pipe(
        Effect.catch((error) =>
          mutate(e.threadId, (doc) => ({ ...doc, notice: error.message })).pipe(Effect.ignore),
        ),
      ),
    ),
    Effect.forkIn(scope),
  );
  const subscribe = (id: ThreadId) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(read(id)),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter((e) => e.id === id),
            Stream.map((e) => e.document),
          ),
        );
      }),
    );
  return ShadowService.of({ read, configure, review, cancel, dismiss, subscribe });
});
export const layer = Layer.effect(ShadowService, make);
