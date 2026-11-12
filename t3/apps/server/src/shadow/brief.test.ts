import { expect, it } from "@effect/vitest";
import { MessageId } from "@t3tools/contracts";
import { buildReviewContext } from "./brief.ts";

it("keeps the original objective, recent corrections, and an independently labelled implementation report", () => {
  const messages = Array.from({ length: 10 }, (_, i) => ({
    id: MessageId.make(`request-${i}`),
    role: "user" as const,
    text: `Requirement ${i}`,
  }));
  const context = buildReviewContext([
    ...messages,
    { id: MessageId.make("report"), role: "assistant", text: "Implemented; tests passed." },
    { id: MessageId.make("system"), role: "system", text: "Private system material" },
  ]);
  expect(context.brief.originalRequest?.text).toBe("Requirement 0");
  expect(context.brief.recentRequestsAndCorrections.map((m) => m.text)).toEqual([
    "Requirement 6",
    "Requirement 7",
    "Requirement 8",
    "Requirement 9",
  ]);
  expect(context.brief.omittedRequestCount).toBe(5);
  expect(context.brief.implementationReport?.messageId).toBe("report");
  expect(context.transcript).toContain("Requirement 3");
  expect(context.transcript).not.toContain("Private system material");
  const long = buildReviewContext([
    { id: MessageId.make("long"), role: "user", text: "x".repeat(20000) },
  ]);
  expect(long.brief.originalRequest?.truncated).toBe(true);
  expect(long.brief.originalRequest?.text.length).toBe(4000);
  expect(JSON.parse(long.transcript).text.length).toBe(20000);
  expect(buildReviewContext([]).brief.originalRequest).toBeNull();
});
