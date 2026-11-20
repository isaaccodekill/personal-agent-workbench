import { FolderGit2Icon, FolderIcon, HistoryIcon } from "lucide-react";

import type { EnvMode } from "./BranchToolbar.logic";
import { Button } from "./ui/button";
import { Toggle, ToggleGroup } from "./ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

export function WorkspaceModeChoice({
  mode,
  onChange,
  previousWorktreeLabel,
  onUsePreviousWorktree,
}: {
  mode: EnvMode;
  onChange: (mode: EnvMode) => void;
  previousWorktreeLabel: string | null;
  onUsePreviousWorktree: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1" data-composer-context-control>
      <ToggleGroup
        aria-label="New chat workspace"
        value={[mode]}
        onValueChange={(values) => {
          const value = values[0];
          if (value === "local" || value === "worktree") onChange(value);
        }}
      >
        <Tooltip>
          <TooltipTrigger render={<Toggle value="local" aria-label="Local checkout" />}>
            <FolderIcon />
            Local
          </TooltipTrigger>
          <TooltipPopup>
            Work in the current checkout, including your uncommitted changes.
          </TooltipPopup>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Toggle value="worktree" aria-label="New worktree" />}>
            <FolderGit2Icon />
            New worktree
          </TooltipTrigger>
          <TooltipPopup>
            Create a separate checkout from the selected branch when you send. Uncommitted changes
            stay here.
          </TooltipPopup>
        </Tooltip>
      </ToggleGroup>
      {previousWorktreeLabel ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Reuse previous worktree"
                onClick={onUsePreviousWorktree}
              />
            }
          >
            <HistoryIcon />
          </TooltipTrigger>
          <TooltipPopup>Reuse {previousWorktreeLabel}</TooltipPopup>
        </Tooltip>
      ) : null}
    </div>
  );
}
