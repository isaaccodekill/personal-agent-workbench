import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

vi.mock(import("./PullRequestDetailPanel"), () => ({
  PullRequestDetailPanel: ((props: { onToggleReviewChat?: () => void }) => (
    <div>
      <p>Pull request details</p>
      <button type="button" onClick={props.onToggleReviewChat}>
        Ask agent
      </button>
    </div>
  )) as never,
}));
vi.mock(import("../ChatView"), () => ({ default: (() => <p>Review chat messages</p>) as never }));
vi.mock(import("../chat/DiagramCanvasPanel"), () => ({
  default: (() => <p>Canvas board</p>) as never,
}));

import "~/index.css";
import type { ComponentProps } from "react";
import { useRightPanelStore } from "~/rightPanelStore";
import { render } from "../../../test/render";
import { PullRequestReviewWorkspace } from "./PullRequestReviewWorkspace";

const environmentId = EnvironmentId.make("environment");
const reference = { projectId: ProjectId.make("project"), repository: "owner/repo", number: 554 };
const chat = scopeThreadRef(environmentId, ThreadId.make("review-chat"));
// The details panel is mocked, so only the props the workspace itself reads matter.
const props = { environmentId, reference, onChatOpen: () => {} } as unknown as ComponentProps<
  typeof PullRequestReviewWorkspace
>;

it("opens the review chat's canvas in place of the pull request details", async () => {
  localStorage.setItem(
    `t3.pr-review-chat:${JSON.stringify([environmentId, "", reference.repository, reference.number])}`,
    JSON.stringify(chat),
  );
  await using screen = await render(<PullRequestReviewWorkspace {...props} />);
  await screen.getByRole("button", { name: "Ask agent" }).click();
  await expect.element(page.getByText("Review chat messages")).toBeInTheDocument();

  useRightPanelStore.getState().open(chat, "canvas");
  await expect.element(page.getByText("Canvas board")).toBeInTheDocument();
  await expect.element(page.getByText("Pull request details")).not.toBeVisible();

  await page.getByRole("button", { name: "Close canvas" }).click();
  await expect.element(page.getByText("Canvas board")).not.toBeInTheDocument();
  await expect.element(page.getByText("Pull request details")).toBeVisible();
});
