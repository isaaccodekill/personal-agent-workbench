import * as Clock from "effect/Clock";
import {
  CanvasDocument,
  CanvasError,
  type CanvasCreateInput,
  type CanvasProposeInput,
  type CanvasDecisionInput,
  type CanvasSaveInput,
  type CanvasReplyInput,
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
import * as ServerConfig from "../config.ts";
import { mermaidSyntaxError } from "./mermaidSyntax.ts";

type Result = Effect.Effect<CanvasDocument, CanvasError>;
export class CanvasService extends Context.Service<
  CanvasService,
  {
    readonly read: (threadId: ThreadId) => Result;
    readonly create: (input: typeof CanvasCreateInput.Type) => Result;
    readonly propose: (input: typeof CanvasProposeInput.Type) => Result;
    readonly decide: (input: typeof CanvasDecisionInput.Type) => Result;
    readonly save: (input: typeof CanvasSaveInput.Type) => Result;
    readonly reply: (input: typeof CanvasReplyInput.Type) => Result;
    readonly subscribe: (threadId: ThreadId) => Stream.Stream<CanvasDocument, CanvasError>;
  }
>()("t3/canvas/CanvasService") {}

const decodeDocument = Schema.decodeEffect(Schema.fromJsonString(CanvasDocument));
const encodeDocument = Schema.encodeEffect(Schema.fromJsonString(CanvasDocument));
const isCanvasError = Schema.is(CanvasError);

// The canvas renders Mermaid in the browser, so a source that does not parse saves as a blank
// board. Refusing it here returns the parse error to the agent, which can correct and retry.
const requireRenderableSource = Effect.fn("CanvasService.requireRenderableSource")(function* (
  format: string,
  source: string,
) {
  if (format !== "mermaid") return;
  const problem = yield* mermaidSyntaxError(source);
  if (problem === undefined) return;
  return yield* new CanvasError({
    message: `This Mermaid source does not parse, so the canvas cannot draw it. Fix it and retry. Inside a sequenceDiagram, a semicolon ends a statement, even inside a Note or message text.\n${problem}`,
  });
});

const empty: CanvasDocument = { revision: 0, diagrams: [], updates: [], pins: [], scene: "" };
const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const lock = yield* Semaphore.make(1);
  const changes = yield* PubSub.unbounded<{ threadId: ThreadId; document: CanvasDocument }>();
  const root = path.join(config.baseDir, "canvas");
  const filename = (id: ThreadId) => path.join(root, `${encodeURIComponent(id)}.json`);
  const read = Effect.fn("CanvasService.read")(
    function* (id: ThreadId) {
      const file = filename(id);
      if (!(yield* fs.exists(file))) return empty;
      const text = yield* fs.readFileString(file);
      return yield* decodeDocument(text);
    },
    Effect.mapError(
      () => new CanvasError({ message: "Could not read this conversation's canvas." }),
    ),
  );
  const mutate = Effect.fn("CanvasService.mutate")(function* (
    threadId: ThreadId,
    change: (doc: CanvasDocument) => CanvasDocument,
  ) {
    return yield* lock
      .withPermits(1)(
        Effect.gen(function* () {
          const previous = yield* read(threadId);
          const next = yield* Effect.try({
            try: () => change(previous),
            catch: (error) =>
              isCanvasError(error) ? error : new CanvasError({ message: "Invalid canvas change." }),
          });
          if (next === previous) return previous;
          const document = { ...next, revision: previous.revision + 1 };
          yield* fs.makeDirectory(root, { recursive: true });
          const file = filename(threadId);
          yield* fs.writeFileString(`${file}.tmp`, yield* encodeDocument(document));
          yield* fs.rename(`${file}.tmp`, file);
          yield* PubSub.publish(changes, { threadId, document });
          return document;
        }),
      )
      .pipe(
        Effect.mapError((error) =>
          isCanvasError(error) ? error : new CanvasError({ message: "Could not save the canvas." }),
        ),
      );
  });
  const create = Effect.fn("CanvasService.create")(function* (
    input: typeof CanvasCreateInput.Type,
  ) {
    yield* requireRenderableSource(input.format, input.source);
    return yield* mutate(input.threadId, (doc) => {
      const existing = doc.diagrams.find((d) => d.id === input.id);
      if (existing) {
        if (existing.source === input.source && existing.format === input.format) return doc;
        throw new CanvasError({
          message: "This diagram ID already exists. Read it and propose an update.",
        });
      }
      return {
        ...doc,
        diagrams: [
          ...doc.diagrams,
          {
            id: input.id,
            title: input.title,
            format: input.format,
            source: input.source,
            revision: 1,
          },
        ],
      };
    });
  });
  const propose = Effect.fn("CanvasService.propose")(function* (
    input: typeof CanvasProposeInput.Type,
  ) {
    yield* requireRenderableSource(input.format, input.source);
    return yield* mutate(input.threadId, (doc) => {
      const existing = doc.updates.find((p) => p.id === input.id);
      if (existing) {
        if (
          existing.source === input.source &&
          existing.format === input.format &&
          existing.diagramId === input.diagramId &&
          existing.baseRevision === input.baseRevision
        )
          return doc;
        throw new CanvasError({
          message: "This proposal ID already exists with different content.",
        });
      }
      const diagram = doc.diagrams.find((d) => d.id === input.diagramId);
      if (!diagram || diagram.revision !== input.baseRevision)
        throw new CanvasError({
          message: "The diagram changed. Read the canvas again before proposing an update.",
        });
      return {
        ...doc,
        updates: [
          ...doc.updates,
          {
            id: input.id,
            diagramId: input.diagramId,
            baseRevision: input.baseRevision,
            format: input.format,
            source: input.source,
          },
        ],
      };
    });
  });
  const decide = Effect.fn("CanvasService.decide")((input: typeof CanvasDecisionInput.Type) =>
    mutate(input.threadId, (doc) => {
      const proposal = doc.updates.find((p) => p.id === input.id);
      if (!proposal) return doc;
      if (
        input.apply &&
        !doc.diagrams.some(
          (d) => d.id === proposal.diagramId && d.revision === proposal.baseRevision,
        )
      )
        throw new CanvasError({
          message: "This update is stale. Dismiss it and ask the agent for a fresh revision.",
        });
      return {
        ...doc,
        updates: doc.updates.filter((p) => p.id !== input.id),
        diagrams: input.apply
          ? doc.diagrams.map((d) =>
              d.id === proposal.diagramId
                ? {
                    ...d,
                    source: proposal.source,
                    format: proposal.format,
                    revision: d.revision + 1,
                  }
                : d,
            )
          : doc.diagrams,
      };
    }),
  );
  const save = Effect.fn("CanvasService.save")((input: typeof CanvasSaveInput.Type) =>
    mutate(input.threadId, (doc) => {
      if (doc.revision !== input.baseRevision)
        throw new CanvasError({
          message: "The canvas changed elsewhere. Reload it before saving your changes.",
        });
      const pins = input.pins.map((pin) => {
        const existing = doc.pins.find((p) => p.id === pin.id);
        return {
          ...pin,
          comments: [
            ...new Map(
              [...(existing?.comments ?? []), ...pin.comments].map((c) => [c.id, c]),
            ).values(),
          ],
        };
      });
      if (doc.scene === input.scene && JSON.stringify(doc.pins) === JSON.stringify(pins))
        return doc;
      return { ...doc, scene: input.scene, pins };
    }),
  );
  const reply = Effect.fn("CanvasService.reply")(function* (input: typeof CanvasReplyInput.Type) {
    const createdAt = yield* Clock.currentTimeMillis;
    return yield* mutate(input.threadId, (doc) => {
      const pin = doc.pins.find((p) => p.id === input.pinId);
      if (!pin)
        throw new CanvasError({
          message: "That comment pin does not exist. Read the canvas first.",
        });
      if (pin.comments.some((c) => c.id === input.id)) return doc;
      return {
        ...doc,
        pins: doc.pins.map((p) =>
          p.id === input.pinId
            ? {
                ...p,
                comments: [
                  ...p.comments,
                  {
                    id: input.id,
                    text: input.text,
                    agent: true,
                    role: "agent" as const,
                    createdAt,
                  },
                ],
              }
            : p,
        ),
      };
    });
  });
  const subscribe = (threadId: ThreadId) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const queue = yield* PubSub.subscribe(changes);
        const initial = yield* read(threadId);
        return Stream.concat(
          Stream.make(initial),
          Stream.fromSubscription(queue).pipe(
            Stream.filter((e) => e.threadId === threadId && e.document.revision > initial.revision),
            Stream.map((e) => e.document),
          ),
        );
      }),
    );
  return CanvasService.of({ read, create, propose, decide, save, reply, subscribe });
});
export const layer = Layer.effect(CanvasService, make);
