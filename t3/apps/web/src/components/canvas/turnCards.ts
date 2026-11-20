interface TurnItem {
  id: string;
  runId: string | null;
  type: string;
  status: string;
  toolName?: string | null;
  input?: unknown;
}
interface Row {
  position: number;
  sourceThreadId: string;
  item: TurnItem;
}
export interface CanvasTurnCard {
  key: string;
  diagramId: string;
  title: string;
  update: boolean;
}

export function canvasTurnCards(rows: readonly Row[], messageId: string): CanvasTurnCard[] {
  const message = rows.find(({ item }) => item.id === messageId);
  if (!message || message.item.runId === null) return [];
  const sameRun = rows.filter(
    (row) => row.sourceThreadId === message.sourceThreadId && row.item.runId === message.item.runId,
  );
  const previous = Math.max(
    -1,
    ...sameRun
      .filter((row) => row.position < message.position && row.item.type === "assistant_message")
      .map((row) => row.position),
  );
  return sameRun.flatMap(({ item, position }) => {
    if (
      position <= previous ||
      position >= message.position ||
      item.type !== "dynamic_tool" ||
      item.status !== "completed"
    )
      return [];
    // Providers name MCP tools "mcp__t3__canvas_create", "t3-code.canvas_create", or bare.
    const match = item.toolName?.match(/(?:^|__|[.:/])canvas_(create|propose_update)$/);
    if (!match) return [];
    let input = item.input;
    if (typeof input === "string") {
      try {
        input = JSON.parse(input);
      } catch {
        return [];
      }
    }
    if (!input || typeof input !== "object") return [];
    const args = input as Record<string, unknown>;
    if (typeof args.threadId === "string" && args.threadId !== message.sourceThreadId) return [];
    const update = match[1] === "propose_update";
    const diagramId = update ? args.diagramId : args.id;
    if (typeof diagramId !== "string" || !diagramId) return [];
    return [
      {
        key: item.id,
        diagramId,
        title: typeof args.title === "string" ? args.title : "Diagram update",
        update,
      },
    ];
  });
}
