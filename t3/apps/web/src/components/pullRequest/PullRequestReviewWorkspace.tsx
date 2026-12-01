import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  DEFAULT_SERVER_SETTINGS,
  ScopedThreadRef,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { MessageSquareIcon, PanelsTopLeftIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useRef, useState, type ComponentProps } from "react";
import * as Schema from "effect/Schema";

import ChatView from "../ChatView";
import { BackgroundThreadContext } from "../chat/backgroundThread";
import { ComposerHandleContext } from "~/composerHandleContext";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { newThreadId } from "~/lib/utils";
import { selectActiveRightPanel, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentServerConfigsAtom } from "~/state/server";
import { readProject, waitForThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { PullRequestDetailPanel } from "./PullRequestDetailPanel";
import { writeHandoffToComposer } from "./usePullRequestActions";

const DiagramCanvasPanel = lazy(() => import("../chat/DiagramCanvasPanel"));

const ReviewChatReference = Schema.NullOr(ScopedThreadRef);

export function PullRequestReviewWorkspace({
  onChatOpen,
  ...props
}: ComponentProps<typeof PullRequestDetailPanel> & { onChatOpen: () => void }) {
  const { environmentId, reference } = props;
  const [savedChat, setSavedChat] = useLocalStorage(
    `t3.pr-review-chat:${JSON.stringify([environmentId, reference.host ?? "", reference.repository, reference.number])}`,
    null as ScopedThreadRef | null,
    ReviewChatReference,
  );
  const [actionRail, setActionRail] = useState<HTMLElement | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const pending = useRef(false);
  const create = useOrchestrationCommand(threadEnvironment.create, { reportFailure: false });
  // The embedded review chat has no panel of its own, so its canvas opens here, over the details.
  const canvasOpen = useRightPanelStore(
    (state) =>
      chatOpen &&
      savedChat !== null &&
      selectActiveRightPanel(state.byThreadKey, savedChat) === "canvas",
  );
  const showChat = () => {
    setChatOpen(true);
    onChatOpen();
  };

  // Returns the review chat, or the reason it could not be opened.
  const reviewChatFor = async (
    projectRef: ScopedProjectRef,
    title: string,
  ): Promise<ScopedThreadRef | string> => {
    if (savedChat !== null) {
      return (await waitForThreadShell(savedChat))
        ? savedChat
        : "The saved review chat is unavailable. Open it from the sidebar to check its status.";
    }
    const config = appAtomRegistry.get(environmentServerConfigsAtom).get(projectRef.environmentId);
    const settings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
    const project = readProject(projectRef);
    const resolved = resolveProjectSettings(settings, projectRef.projectId, project ?? undefined);
    const modelSelection =
      resolved.settings.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(
        config?.providers ?? [],
        settings,
        projectRef.projectId,
      );
    if (!modelSelection) return "Choose an available agent in Settings → Providers first.";
    const target = scopeThreadRef(projectRef.environmentId, newThreadId());
    const result = await create({
      environmentId: projectRef.environmentId,
      input: {
        threadId: target.threadId,
        projectId: projectRef.projectId,
        title: `Review #${reference.number}: ${title}`,
        modelSelection,
        runtimeMode: resolved.settings.defaultRuntimeMode,
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      },
    });
    if (result._tag === "Failure") {
      const cause = squashAtomCommandFailure(result);
      return cause instanceof Error ? cause.message : String(cause);
    }
    // Save before waiting so a delayed projection never creates a duplicate review chat.
    setSavedChat(target);
    return (await waitForThreadShell(target))
      ? target
      : "Review chat was created but is still connecting. Try opening it again.";
  };

  const ask: NonNullable<ComponentProps<typeof PullRequestDetailPanel>["onAskInReview"]> = async (
    task,
    projectRef: ScopedProjectRef,
    title,
  ) => {
    if (pending.current) return;
    pending.current = true;
    setCreating(true);
    const target = await reviewChatFor(projectRef, title).catch((error: unknown) =>
      error instanceof Error ? error.message : String(error),
    );
    pending.current = false;
    setCreating(false);
    if (typeof target === "string") {
      toastManager.add({ type: "error", title: "Could not open review chat", description: target });
      return;
    }
    writeHandoffToComposer(target, task);
    showChat();
  };

  return (
    <div className="@container/review flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-end gap-2 border-b border-border px-3">
        <span className="mr-auto truncate text-xs text-muted-foreground">
          Review {reference.repository} #{reference.number}
        </span>
        {creating ? (
          <span role="status" className="text-xs text-muted-foreground">
            Opening chat…
          </span>
        ) : null}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col @[900px]/review:flex-row">
          <div className={canvasOpen ? "hidden" : "min-h-0 min-w-0 flex-1 overflow-hidden"}>
            <PullRequestDetailPanel
              {...props}
              onAskInReview={ask}
              actionRail={actionRail}
              reviewChatOpen={chatOpen}
              onToggleReviewChat={
                savedChat ? () => (chatOpen ? setChatOpen(false) : showChat()) : undefined
              }
            />
          </div>
          {canvasOpen && savedChat ? (
            <section
              aria-label="Review chat canvas"
              className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3">
                <PanelsTopLeftIcon className="size-3.5" />
                <span className="flex-1 text-xs font-medium">Canvas</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Close canvas"
                  onClick={() => useRightPanelStore.getState().close(savedChat)}
                >
                  <XIcon />
                </Button>
              </div>
              <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                <Suspense fallback={null}>
                  <DiagramCanvasPanel threadRef={savedChat} composerTarget={savedChat} />
                </Suspense>
              </div>
            </section>
          ) : null}
          {chatOpen && savedChat ? (
            <section
              aria-label="PR agent conversation"
              data-side-chat-pane
              className="order-first flex h-[45%] min-h-60 shrink-0 flex-col border-b border-border @[900px]/review:h-auto @[900px]/review:w-[38%] @[900px]/review:min-w-80 @[900px]/review:border-b-0 @[900px]/review:border-r"
            >
              <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3">
                <MessageSquareIcon className="size-3.5" />
                <span className="flex-1 text-xs font-medium">
                  Review chat · #{reference.number}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Close review chat"
                  onClick={() => setChatOpen(false)}
                >
                  <XIcon />
                </Button>
              </div>
              <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                <BackgroundThreadContext value>
                  <ComposerHandleContext value={null}>
                    <ChatView
                      environmentId={savedChat.environmentId}
                      threadId={savedChat.threadId}
                      routeKind="server"
                      embedded={{
                        openToolDiff: () =>
                          toastManager.add({
                            type: "info",
                            title:
                              "Open the review chat from the sidebar to inspect local file changes.",
                          }),
                        runShellCommand: () =>
                          toastManager.add({
                            type: "info",
                            title: "Open the review chat from the sidebar to use its terminal.",
                          }),
                      }}
                    />
                  </ComposerHandleContext>
                </BackgroundThreadContext>
              </div>
            </section>
          ) : null}
        </div>
        <aside
          ref={setActionRail}
          aria-label="PR actions"
          className="flex w-12 shrink-0 flex-col items-center gap-2 border-l border-border bg-sidebar/40 py-3"
        />
      </div>
    </div>
  );
}
