import type { ScopedThreadRef } from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { PanelsTopLeftIcon } from "lucide-react";
import { useThreadVisibleTurnItems } from "../../state/entities";
import { diagramBlocks } from "./board";
import { useCanvasRemote } from "./remote";
import { canvasTurnCards } from "./turnCards";
import { openCanvas, proposeDiagram } from "./workflow";
import styles from "./canvas.module.css";

export function CanvasMessageCards({
  threadRef,
  messageId,
  text,
}: {
  threadRef: ScopedThreadRef;
  messageId: string;
  text: string;
}) {
  const items = useThreadVisibleTurnItems(threadRef);
  const document = useCanvasRemote((s) => s.documents[scopedThreadKey(threadRef)]);
  const cards = canvasTurnCards(items, messageId);
  const blocks = cards.length
    ? []
    : [...new Map(diagramBlocks(text).map((block) => [block.source, block])).values()];
  if (!cards.length && !blocks.length) return null;
  return (
    <div className="my-3 flex min-w-0 flex-col gap-2" aria-label="Canvas diagrams">
      {cards.map((card) => {
        const diagram = document?.diagrams.find((d) => d.id === card.diagramId);
        return (
          <button
            key={card.key}
            type="button"
            className={styles["canvas-card"]}
            onClick={() => openCanvas(threadRef, card.diagramId)}
          >
            <PanelsTopLeftIcon size={20} aria-hidden="true" />
            <span className={styles["canvas-card-copy"]}>
              <strong>{card.update ? (diagram?.title ?? card.title) : card.title}</strong>
              <small>
                {card.update ? "Update proposed · Open canvas" : "Diagram created · Open canvas"}
              </small>
            </span>
          </button>
        );
      })}
      {blocks.map((block, index) => (
        <button
          key={block.source}
          type="button"
          className={styles["canvas-card"]}
          onClick={() => proposeDiagram(threadRef, block.format, block.source)}
        >
          <PanelsTopLeftIcon size={20} aria-hidden="true" />
          <span className={styles["canvas-card-copy"]}>
            <strong>
              {block.format === "mermaid" ? "Mermaid diagram" : "Excalidraw diagram"}
              {blocks.length > 1 ? ` ${index + 1}` : ""}
            </strong>
            <small>Open diagram on canvas</small>
          </span>
        </button>
      ))}
    </div>
  );
}
