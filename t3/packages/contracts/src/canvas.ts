import * as Schema from "effect/Schema";
import { ThreadId } from "./baseSchemas.ts";

const Text = Schema.String.check(Schema.isMaxLength(500_000));
export const CanvasFormat = Schema.Literals(["mermaid", "excalidraw"]);
export const CanvasDiagram = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  format: CanvasFormat,
  source: Text,
  revision: Schema.Number,
});
export const CanvasUpdate = Schema.Struct({
  id: Schema.String,
  diagramId: Schema.String,
  baseRevision: Schema.Number,
  format: CanvasFormat,
  source: Text,
});
export const CanvasCommentRecord = Schema.Struct({
  id: Schema.String,
  text: Text,
  agent: Schema.Boolean,
  role: Schema.optional(Schema.Literals(["user", "agent"])),
  createdAt: Schema.Number,
});
export const CanvasFocusTarget = Schema.Struct({
  elementId: Schema.String,
  diagramId: Schema.optional(Schema.String),
  label: Schema.String,
});
export const CanvasPinRecord = Schema.Struct({
  id: Schema.String,
  x: Schema.Number,
  y: Schema.Number,
  threadId: Schema.optional(ThreadId),
  focus: Schema.optional(CanvasFocusTarget),
  comments: Schema.Array(CanvasCommentRecord),
});
export const CanvasDocument = Schema.Struct({
  revision: Schema.Number,
  diagrams: Schema.Array(CanvasDiagram),
  updates: Schema.Array(CanvasUpdate),
  pins: Schema.Array(CanvasPinRecord),
  scene: Schema.String.check(Schema.isMaxLength(8_000_000)),
});
export type CanvasDocument = typeof CanvasDocument.Type;
export const CanvasThreadInput = Schema.Struct({ threadId: ThreadId });
export const CanvasCreateInput = Schema.Struct({
  threadId: ThreadId,
  id: Schema.String,
  title: Schema.String,
  format: CanvasFormat,
  source: Text,
});
export const CanvasProposeInput = Schema.Struct({
  threadId: ThreadId,
  id: Schema.String,
  diagramId: Schema.String,
  baseRevision: Schema.Number,
  format: CanvasFormat,
  source: Text,
});
export const CanvasDecisionInput = Schema.Struct({
  threadId: ThreadId,
  id: Schema.String,
  apply: Schema.Boolean,
});
export const CanvasSaveInput = Schema.Struct({
  threadId: ThreadId,
  baseRevision: Schema.Number,
  scene: CanvasDocument.fields.scene,
  pins: CanvasDocument.fields.pins,
});
export const CanvasReplyInput = Schema.Struct({
  threadId: ThreadId,
  pinId: Schema.String,
  id: Schema.String,
  text: Text,
});
export class CanvasError extends Schema.TaggedError<CanvasError>()("CanvasError", {
  message: Schema.String,
}) {}
