import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import { ThreadId } from "@t3tools/contracts";
import * as ServerConfig from "../config.ts";
import * as CanvasService from "./CanvasService.ts";

const layer = CanvasService.layer.pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-canvas-test-" })),
  Layer.provideMerge(NodeServices.layer),
);
it.effect("persists diagrams and refuses stale updates without losing comments", () =>
  Effect.gen(function* () {
    const service = yield* CanvasService.CanvasService;
    const threadId = ThreadId.make("canvas-test");
    const input = {
      threadId,
      id: "architecture",
      title: "Architecture",
      format: "mermaid" as const,
      source: "flowchart LR\nA-->B",
    };
    const created = yield* service.create(input);
    expect((yield* service.create(input)).revision).toBe(created.revision);
    yield* service.save({
      threadId,
      baseRevision: created.revision,
      scene: "{}",
      pins: [{ id: "pin", x: 10, y: 20, comments: [] }],
    });
    const saved = yield* service.read(threadId);
    expect(
      (yield* service.save({
        threadId,
        baseRevision: saved.revision,
        scene: saved.scene,
        pins: saved.pins,
      })).revision,
    ).toBe(saved.revision);
    yield* service.reply({ threadId, pinId: "pin", id: "reply", text: "This connects A to B." });
    yield* service.propose({
      threadId,
      id: "p1",
      diagramId: "architecture",
      baseRevision: 1,
      format: "mermaid",
      source: "flowchart LR\nA-->C",
    });
    expect(
      yield* service
        .propose({
          threadId,
          id: "p1",
          diagramId: "architecture",
          baseRevision: 1,
          format: "excalidraw",
          source: "flowchart LR\nA-->C",
        })
        .pipe(Effect.flip),
    ).toMatchObject({ message: expect.stringContaining("different content") });
    yield* service.propose({
      threadId,
      id: "p2",
      diagramId: "architecture",
      baseRevision: 1,
      format: "mermaid",
      source: "flowchart LR\nA-->D",
    });
    const applied = yield* service.decide({ threadId, id: "p1", apply: true });
    expect(applied.diagrams[0]?.revision).toBe(2);
    expect(applied.pins[0]?.comments[0]?.text).toBe("This connects A to B.");
    expect(
      yield* service.decide({ threadId, id: "p2", apply: true }).pipe(Effect.flip),
    ).toMatchObject({ message: expect.stringContaining("stale") });
    expect(
      yield* service.save({ threadId, baseRevision: 1, scene: "lost", pins: [] }).pipe(Effect.flip),
    ).toMatchObject({ message: expect.stringContaining("changed elsewhere") });
    yield* service.decide({ threadId, id: "p2", apply: false });
    const current = yield* service.read(threadId);
    const fs = yield* FileSystem.FileSystem;
    const config = yield* ServerConfig.ServerConfig;
    const files = yield* fs.readDirectory(`${config.baseDir}/canvas`);
    expect(files).toEqual(["canvas-test.json"]);
    expect(
      JSON.parse(yield* fs.readFileString(`${config.baseDir}/canvas/canvas-test.json`)),
    ).toEqual(current);
    const other = yield* service.read(ThreadId.make("another-thread"));
    expect(other.diagrams).toEqual([]);
  }).pipe(Effect.provide(layer)),
);

it.effect("refuses Mermaid that cannot be drawn and returns the parse error", () =>
  Effect.gen(function* () {
    const service = yield* CanvasService.CanvasService;
    const threadId = ThreadId.make("canvas-syntax-test");
    // A semicolon ends a sequence statement, so this note leaves "open" as a broken message.
    const broken = {
      threadId,
      id: "lifecycle",
      title: "Lifecycle",
      format: "mermaid" as const,
      source:
        "sequenceDiagram\n  Note over Model,App: BEFORE: Inventory is open; command is offered\n  User->>Model: Visualize",
    };
    const refused = yield* service.create(broken).pipe(Effect.flip);
    expect(refused.message).toContain("does not parse");
    expect(refused.message).toContain("Parse error on line");
    expect((yield* service.read(threadId)).diagrams).toEqual([]);

    for (const source of [
      "sequenceDiagram\n  Note over Model,App: Inventory is open, command is offered\n  User->>Model: Visualize",
      'flowchart TD\n  A["first<br>line"] --> B',
      "classDiagram\n  class Command\n  Command <|-- Inventory",
    ]) {
      yield* service.create({ ...broken, id: source.split("\n")[0]!, source });
    }
    const created = yield* service.read(threadId);
    expect(created.diagrams).toHaveLength(3);

    const update = {
      threadId,
      id: "bad-update",
      diagramId: created.diagrams[0]!.id,
      baseRevision: created.diagrams[0]!.revision,
      format: "mermaid" as const,
      source: broken.source,
    };
    expect((yield* service.propose(update).pipe(Effect.flip)).message).toContain("does not parse");
    expect((yield* service.read(threadId)).updates).toEqual([]);

    // Excalidraw scenes are not Mermaid and are stored as given.
    yield* service.create({ ...broken, id: "scene", format: "excalidraw", source: "{}" });
  }).pipe(Effect.provide(layer)),
);
