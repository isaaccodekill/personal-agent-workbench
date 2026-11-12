import * as Effect from "effect/Effect";
import type { CanvasDocument, ThreadId } from "@t3tools/contracts";
import * as CanvasService from "../../../canvas/CanvasService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readThread } from "../../threadAccess.ts";
import { CanvasToolkit } from "./tools.ts";

const withoutScene = ({ scene: _scene, ...document }: CanvasDocument) => document;
const target = Effect.fn("canvas.target")(function* (threadId: ThreadId | undefined) {
  const context = yield* readThread(threadId);
  return context.projection.thread.id;
});
export const layer = McpToolAccess.toLayer(CanvasToolkit, {
  canvas_read: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const service = yield* CanvasService.CanvasService;
      return withoutScene(yield* service.read(yield* target(input.threadId)));
    }),
  ),
  canvas_create: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        return withoutScene(
          yield* service.create({ ...input, threadId: yield* target(input.threadId) }),
        );
      }),
  ),
  canvas_propose_update: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        return withoutScene(
          yield* service.propose({ ...input, threadId: yield* target(input.threadId) }),
        );
      }),
  ),
  canvas_reply: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        return withoutScene(
          yield* service.reply({ ...input, threadId: yield* target(input.threadId) }),
        );
      }),
  ),
});
