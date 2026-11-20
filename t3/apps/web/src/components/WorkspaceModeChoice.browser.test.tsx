import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";
import type { EnvMode } from "./BranchToolbar.logic";
import { WorkspaceModeChoice } from "./WorkspaceModeChoice";

it("chooses local or a new worktree without clearing the selection", async () => {
  function Composer() {
    const [mode, setMode] = useState<EnvMode>("local");
    return (
      <WorkspaceModeChoice
        mode={mode}
        onChange={setMode}
        previousWorktreeLabel={null}
        onUsePreviousWorktree={() => {}}
      />
    );
  }
  await using screen = await render(<Composer />);
  const local = screen.getByRole("button", { name: "Local checkout", exact: true });
  const worktree = screen.getByRole("button", { name: "New worktree", exact: true });
  await expect.element(local).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(worktree);
  await expect.element(worktree).toHaveAttribute("aria-pressed", "true");
  await expect.element(local).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(worktree);
  await expect.element(worktree).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(local);
  await expect.element(local).toHaveAttribute("aria-pressed", "true");
});

it("keeps reusing the previous worktree a separate explicit action", async () => {
  const onChange = vi.fn();
  const onReuse = vi.fn();
  await using screen = await render(
    <WorkspaceModeChoice
      mode="local"
      onChange={onChange}
      previousWorktreeLabel="feature/payments"
      onUsePreviousWorktree={onReuse}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Reuse previous worktree" }));
  expect(onReuse).toHaveBeenCalledOnce();
  expect(onChange).not.toHaveBeenCalled();
});
