import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { ToastProvider, toastManager } from "./ui/toast";
import { completionPreview, showCompletionNotification } from "./completionNotification";

it("opens a completed chat from its card and dismisses without opening", async () => {
  await using _screen = await render(<ToastProvider>{null}</ToastProvider>);
  const open = vi.fn();
  const first = showCompletionNotification({
    title: "Finished test work",
    description: "Tests passed",
    onOpen: open,
  });
  await expect.element(page.getByText("Finished test work")).toBeVisible();
  await page.getByRole("button", { name: "Open completed chat" }).click();
  expect(open).toHaveBeenCalledTimes(1);
  toastManager.close(first);
  const second = showCompletionNotification({
    title: "Second finished task",
    description: "Ready",
    onOpen: open,
  });
  await expect.element(page.getByText("Second finished task")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notification" }).last().click();
  expect(open).toHaveBeenCalledTimes(1);
  toastManager.close(second);
});

it("never presents the user's request as the agent's completion", () => {
  expect(completionPreview({ role: "user", text: "Please fix this" })).toBe(
    "Work finished. Open the chat to see the result.",
  );
  expect(
    completionPreview({
      role: "assistant",
      text: "**Done**\n\nSee [results](https://example.com).",
    }),
  ).toBe("Done See results.");
});
