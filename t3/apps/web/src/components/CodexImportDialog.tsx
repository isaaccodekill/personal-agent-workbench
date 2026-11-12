import { useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import {
  CommandId,
  type EnvironmentId,
  type AgentSessionConversation,
  type AgentSessionProjectCandidate,
  type ModelSelection,
} from "@t3tools/contracts";
import { DownloadIcon } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
} from "./ui/dialog";
import { usePrimaryEnvironmentId } from "../state/environments";
import { serverEnvironment } from "../state/server";
import { agentSessionScan, agentSessionImport } from "../state/agentSessions";
import { projectEnvironment } from "../state/projects";
import { useAtomCommand } from "../state/use-atom-command";
import { readProjects } from "../state/entities";
import { newProjectId } from "../lib/utils";

export function CodexImportDialog({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const environmentId = usePrimaryEnvironmentId();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size={compact ? "icon-sm" : "sm"}
        aria-label="Import from Codex"
        onClick={() => setOpen(true)}
      >
        <DownloadIcon className="size-4" />
        {!compact && "Import from Codex"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Import from Codex</DialogTitle>
            <DialogDescription>
              Bring local conversations into OMP. Your files and original Codex chats stay
              untouched.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {environmentId ? (
              <ImportProjects environmentId={environmentId} busy={busy} setBusy={setBusy} />
            ) : (
              <p>Connect a computer to import its local Codex history.</p>
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}
function ImportProjects({
  environmentId,
  busy,
  setBusy,
}: {
  environmentId: EnvironmentId;
  busy: boolean;
  setBusy: (v: boolean) => void;
}) {
  const result = useAtomValue(agentSessionScan({ environmentId, input: {} }));
  const [project, setProject] = useState<AgentSessionProjectCandidate | null>(null);
  const [search, setSearch] = useState("");
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const omp = providers?.find(
    (p) =>
      p.enabled &&
      p.driver === "acpRegistry" &&
      /omp|oh.my.pi/i.test(`${p.instanceId} ${p.displayName}`),
  );
  const [model, setModel] = useState("");
  const selectedModel = model || omp?.models[0]?.slug || "";
  if (project)
    return (
      <ImportChats
        key={project.path}
        environmentId={environmentId}
        project={project}
        target={omp && selectedModel ? { instanceId: omp.instanceId, model: selectedModel } : null}
        onBack={() => setProject(null)}
        busy={busy}
        setBusy={setBusy}
      />
    );
  const data = AsyncResult.getOrElse(result, () => null);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Choose a folder, then select chats. This scan covers local history active in the last 30
        days, including Codex scratch folders. No agent starts during import.
      </p>
      {!omp ? (
        <p role="alert">Enable OMP in Settings → Providers before importing.</p>
      ) : (
        <label className="block space-y-1 text-sm">
          Continue with OMP · model
          <Input
            aria-label="Import destination model"
            value={selectedModel}
            onChange={(e) => setModel(e.target.value)}
          />
        </label>
      )}
      <Input
        aria-label="Find Codex project"
        placeholder="Find a project or folder…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {result.waiting && <p role="status">Scanning local Codex history…</p>}
      {result._tag === "Failure" && (
        <p role="alert">Could not scan this computer. Reconnect and reopen this dialog.</p>
      )}
      {data?.truncated && <p role="status">Scan limit reached. Some projects may be missing.</p>}
      <div className="space-y-2">
        {data?.candidates
          .filter(
            (c) =>
              c.sources.includes("codex") &&
              `${c.title} ${c.path}`.toLowerCase().includes(search.toLowerCase()),
          )
          .map((c) => (
            <button
              type="button"
              key={c.path}
              disabled={!omp || !selectedModel}
              onClick={() => setProject(c)}
              className="block w-full rounded-lg border p-3 text-left hover:bg-muted/30 disabled:opacity-50"
            >
              <span className="block text-sm font-medium">{c.title}</span>
              <span className="block break-all text-xs text-muted-foreground">{c.path}</span>
              <span className="text-xs text-muted-foreground">
                {c.threadCount} sessions detected{c.alreadyImported ? " · existing T3 project" : ""}
              </span>
            </button>
          ))}
      </div>
      {data && !data.candidates.some((c) => c.sources.includes("codex")) && (
        <p>No local Codex projects found.</p>
      )}
    </div>
  );
}
function ImportChats({
  environmentId,
  project,
  target,
  onBack,
  busy,
  setBusy,
}: {
  environmentId: EnvironmentId;
  project: AgentSessionProjectCandidate;
  target: ModelSelection | null;
  onBack: () => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
}) {
  const result = useAtomValue(
    agentSessionScan({ environmentId, input: { workspaceRoot: project.path } }),
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [brief, setBrief] = useState("");
  const [status, setStatus] = useState("");
  const [done, setDone] = useState(false);
  const create = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importChats = useAtomCommand(agentSessionImport, { reportFailure: false });
  const data = AsyncResult.getOrElse(result, () => null);
  const chats = data?.conversations ?? [];
  const importSelected = async () => {
    if (!target || !selected.length || busy) return;
    setBusy(true);
    setStatus("Importing selected chats…");
    try {
      let projectId =
        readProjects().find(
          (p) => p.environmentId === environmentId && p.workspaceRoot === project.path,
        )?.id ?? project.projectId;
      if (!projectId) {
        projectId = newProjectId();
        const created = await create({
          environmentId,
          input: {
            projectId,
            commandId: CommandId.make(`codex-import:${projectId}`),
            title: project.title,
            workspaceRoot: project.path,
            createWorkspaceRootIfMissing: false,
            defaultModelSelection: target,
          },
        });
        if (created._tag !== "Success") {
          setStatus(
            "Could not open the project folder. Check that it exists and that this connection allows project creation.",
          );
          setBusy(false);
          return;
        }
      }
      const imported = await importChats({
        environmentId,
        input: {
          projectId,
          expectedWorkspaceRoot: project.path,
          codexSessionIds: selected,
          targetModelSelection: target,
          handoffBrief: brief,
        },
      });
      if (imported._tag !== "Success") {
        setStatus(
          "Import failed. Check the provider and connection, then retry. Original Codex chats are unchanged.",
        );
        setBusy(false);
        return;
      }
      setStatus(
        `${imported.value.importedCount} ${imported.value.importedCount === 1 ? "chat" : "chats"} imported or already present. ${imported.value.skippedCount} could not be imported. Open the chats under ${project.title}; review the handoff and send your first message when ready.`,
      );
      setDone(imported.value.skippedCount === 0);
    } catch {
      setStatus("Import could not finish. Please retry; your original Codex chats are unchanged.");
    }
    setBusy(false);
  };
  const toggle = (c: AgentSessionConversation, checked: boolean) => {
    setSelected((old) =>
      checked ? [...old, c.sessionId] : old.filter((id) => id !== c.sessionId),
    );
  };
  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" disabled={busy} onClick={onBack}>
        ← Projects
      </Button>
      <h3 className="font-medium">{project.title}</h3>
      <p className="text-xs text-muted-foreground">
        Import keeps up to 200 user and assistant messages per chat. Tool history, attachments,
        running processes, and Codex-only integrations are not transferred. Stop active Codex work
        before continuing it in OMP.
      </p>
      {result.waiting && <p role="status">Reading conversation previews…</p>}
      {result._tag === "Failure" && <p role="alert">Could not read these conversations.</p>}
      {data?.truncated && (
        <p role="status">Some transcripts exceeded import limits or could not be read.</p>
      )}
      <div className="space-y-2">
        {chats.map((c) => (
          <div key={`${c.providerInstanceId}:${c.sessionId}`} className="rounded-lg border p-3">
            <label className="flex items-start gap-3">
              <Checkbox
                checked={selected.includes(c.sessionId)}
                disabled={busy || done}
                onCheckedChange={(v) => toggle(c, Boolean(v))}
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{c.title}</span>
                <span className="text-xs text-muted-foreground">
                  {new Date(c.updatedAt).toLocaleDateString()} · {c.messageCount} messages
                  {c.omittedMessageCount ? ` · ${c.omittedMessageCount} omitted` : ""}
                </span>
              </span>
            </label>
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                Review source context
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words">{c.firstRequest}</p>
              <p className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">
                {c.latestReply}
              </p>
              <p className="mt-2 break-all text-muted-foreground">Codex session: {c.sessionId}</p>
            </details>
          </div>
        ))}
      </div>
      {data && !chats.length && <p>No eligible Codex chats found in this folder.</p>}
      <label className="block space-y-2 text-sm">
        Handoff instructions for selected chats
        <Textarea
          aria-label="Import handoff brief"
          rows={5}
          maxLength={12000}
          disabled={busy || done}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder="Objective, constraints, important decisions, and next steps. Leave blank to ask OMP to confirm these from the imported history."
        />
      </label>
      <p className="text-xs text-muted-foreground">
        This editable brief supplements the saved conversation. It is not an automatically generated
        summary. No model calls are made during import.
      </p>
      <Button
        disabled={busy || done || !selected.length || !target}
        onClick={() => void importSelected()}
      >
        {busy
          ? "Importing…"
          : `Import ${selected.length || "selected"} ${selected.length === 1 ? "chat" : "chats"} into OMP`}
      </Button>
      {status && (
        <p role="status" className="text-sm">
          {status}
        </p>
      )}
    </div>
  );
}
