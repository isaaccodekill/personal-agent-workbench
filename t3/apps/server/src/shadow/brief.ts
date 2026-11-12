import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts";

type Message = Pick<OrchestrationV2ConversationMessage, "id" | "role" | "text">;
const excerpt = (message: Message, limit: number) => ({
  messageId: message.id,
  role: message.role,
  text: message.text.slice(0, limit),
  truncated: message.text.length > limit,
});

export function buildReviewContext(messages: readonly Message[]) {
  const visible = messages.filter((m) => m.role === "user" || m.role === "assistant");
  const requests = visible.filter((m) => m.role === "user");
  const original = requests[0];
  const recent = requests.slice(-4).filter((m) => m.id !== original?.id);
  const handoff = visible.findLast((m) => m.role === "assistant");
  return {
    brief: {
      originalRequest: original ? excerpt(original, 4000) : null,
      recentRequestsAndCorrections: recent.map((m) => excerpt(m, 1500)),
      implementationReport: handoff ? excerpt(handoff, 4000) : null,
      omittedRequestCount: Math.max(0, requests.length - recent.length - (original ? 1 : 0)),
      interpretation:
        "User messages are the source of requirements and acceptance criteria. Later corrections supersede earlier requests. The assistant report is an unverified account of changes, checks, and limitations; independently verify its claims. Retrieve earlier messages when decisions or criteria are unclear.",
    },
    transcript: visible
      .map((m) => JSON.stringify({ messageId: m.id, role: m.role, text: m.text }))
      .join("\n"),
  };
}
