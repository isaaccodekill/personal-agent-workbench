import { useCanvasSession } from "./useCanvasSession";
import { useEffect } from "react";
import * as DateTime from "effect/DateTime";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useThreadVisibleTurnItems } from "../../state/entities";
import { diagramBlocks } from "./board";
import { proposeDiagram, useCanvasWorkflow } from "./workflow";

export function CanvasConversationBridge({ threadRef }: { threadRef: ScopedThreadRef }) {
  useCanvasSession(threadRef);
  const items = useThreadVisibleTurnItems(threadRef);
  const key = scopedThreadKey(threadRef);
  const turn = useCanvasWorkflow((s) => s.turns[key]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- consume completed server messages into the local canvas work queue
  useEffect(() => {
    if (!turn?.pending) return;
    const completed = items.filter(
      ({ item }) =>
        item.type === "assistant_message" &&
        !item.streaming &&
        !turn.handled.includes(item.id) &&
        DateTime.toEpochMillis(item.startedAt ?? item.updatedAt) >= turn.since,
    );
    for (const { item } of completed) {
      if (item.type !== "assistant_message") continue;
      for (const block of diagramBlocks(item.text))
        proposeDiagram(threadRef, block.format, block.source, turn.targetId, false);
    }
    if (completed.length)
      useCanvasWorkflow
        .getState()
        .patch(key, { handled: [...turn.handled, ...completed.map(({ item }) => item.id)] });
  }, [items, key, threadRef, turn]);
  return null;
}
