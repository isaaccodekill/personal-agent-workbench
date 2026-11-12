export interface CanvasActivityInput {
  connected: boolean;
  busy: boolean;
  active: boolean;
  approvals: boolean;
  input: boolean;
  ended: boolean;
  status?: string | undefined;
  error?: string | null | undefined;
  tool?: string | undefined;
  proposal: boolean;
}
export function canvasActivity(value: CanvasActivityInput) {
  if (!value.connected) return "Connection lost. progress will resume when reconnected";
  if (value.busy) return "Sending your request";
  if (value.approvals) return "Approval needed. open discussion to continue";
  if (value.input) return "The agent has a question. open discussion to answer";
  if (value.error || value.status === "failed")
    return value.error || "The agent could not finish. You can retry your request.";
  if (value.proposal) return "Update ready for your review";
  if (value.ended && value.active) return "Reply received. finishing the turn";
  if (value.active) {
    if (value.status === "queued") return "Queued. waiting for the agent";
    if (value.status === "starting" || value.status === "preparing")
      return "Connecting to the agent";
    if (value.status === "waiting") return "Waiting for a tool or another task";
    return value.tool || "Thinking about your request";
  }
  if (value.status === "interrupted" || value.status === "cancelled")
    return "Stopped. send another message to continue";
  return "Finished";
}
