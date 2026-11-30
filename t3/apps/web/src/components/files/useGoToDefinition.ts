import type { DiffTokenEventBaseProps, FileDiffMetadata, TokenEventBase } from "@pierre/diffs";
import type { EnvironmentId, ProjectDefinitionLocation, ScopedThreadRef } from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import { useRef } from "react";

import { toastManager } from "~/components/ui/toast";
import { useRightPanelStore } from "~/rightPanelStore";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { isMacPlatform } from "~/lib/utils";

/**
 * The workspace file a diff token belongs to, or null when it cannot be looked up: only the
 * new side matches the files on disk, so a deleted line has no definition to ask for.
 */
export function diffTokenFile(
  token: Pick<DiffTokenEventBaseProps, "side">,
  fileDiff: Pick<FileDiffMetadata, "name" | "type">,
): string | null {
  if (token.side !== "additions" || fileDiff.type === "deleted") return null;
  return fileDiff.name;
}

/** Cmd-click on macOS, Ctrl-click elsewhere, as in editors. */
function isGoToDefinitionClick(event: Pick<MouseEvent, "metaKey" | "ctrlKey">): boolean {
  return isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
}

/**
 * Where a definition opens: a workspace file opens at its line in the file panel; a file
 * outside the workspace (a dependency, the standard library) opens by its absolute path.
 */
export function definitionTarget(
  location: ProjectDefinitionLocation,
  cwd: string,
): { path: string; line: number } {
  const relative = workspaceRelativeFilePath(location.path, cwd);
  return { path: relative && relative !== "." ? relative : location.path, line: location.line };
}

/** Prefers a definition in the workspace over a copy in a dependency or typings file. */
export function pickDefinition(
  locations: ReadonlyArray<ProjectDefinitionLocation>,
  cwd: string,
): ProjectDefinitionLocation | undefined {
  return (
    locations.find((location) => {
      const relative = workspaceRelativeFilePath(location.path, cwd);
      return relative !== null && !relative.split("/").includes("node_modules");
    }) ?? locations[0]
  );
}

/**
 * The token click handler for a code view: Cmd/Ctrl-click a name to open its definition,
 * in this file or another. `relativePath` is the workspace file the view shows.
 */
export function useGoToDefinition(input: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly relativePath: string | null;
}) {
  const findDefinition = useAtomCommand(projectEnvironment.findDefinition, {
    reportFailure: false,
  });
  const latest = useRef(0);
  return (
    token: Pick<TokenEventBase, "lineNumber" | "lineCharStart" | "tokenText">,
    event: MouseEvent,
    fileOverride?: string | null,
  ) => {
    const relativePath = fileOverride === undefined ? input.relativePath : fileOverride;
    if (!isGoToDefinitionClick(event) || input.threadRef === null || relativePath === null) {
      return;
    }
    event.preventDefault();
    const threadRef = input.threadRef;
    const request = ++latest.current;
    // The first lookup in a project starts its language server, which can take a while.
    const slow = setTimeout(() => {
      if (latest.current === request) {
        toastManager.add({ type: "info", title: "Starting the language server…" });
      }
    }, 1_500);
    void findDefinition({
      environmentId: input.environmentId,
      input: {
        cwd: input.cwd,
        relativePath,
        line: token.lineNumber,
        character: token.lineCharStart,
      },
    })
      .then((result) => {
        if (latest.current !== request) return;
        if (result._tag === "Failure") {
          toastManager.add({
            type: "error",
            title: "Could not go to definition",
            description: String(squashAtomCommandFailure(result)),
          });
          return;
        }
        const location = pickDefinition(result.value.locations, input.cwd);
        if (!location) {
          toastManager.add({
            type: "info",
            title: `No definition found for ${token.tokenText.trim()}`,
            ...(result.value.server === null
              ? { description: "No language server handles this file type." }
              : {}),
          });
          return;
        }
        const target = definitionTarget(location, input.cwd);
        useRightPanelStore.getState().openFile(threadRef, target.path, target.line);
      })
      .finally(() => clearTimeout(slow));
  };
}
