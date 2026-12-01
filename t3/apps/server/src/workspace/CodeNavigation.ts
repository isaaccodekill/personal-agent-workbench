// @effect-diagnostics nodeBuiltinImport:off globalTimers:off - Long-lived stdio process adapter for `omp lsp-serve`.
/**
 * Go to definition through `omp lsp-serve`: one process per workspace root, kept warm
 * between clicks and stopped after IDLE_SHUTDOWN_MS without requests.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import type { ProjectFindDefinitionInput, ProjectFindDefinitionResult } from "@t3tools/contracts";
import { ProjectFindDefinitionError } from "@t3tools/contracts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { isNetworkPath } from "@t3tools/shared/path";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerSettings from "../serverSettings.ts";
import * as WorkspacePaths from "./WorkspacePaths.ts";

/** A language server stays warm this long after its last request. */
const IDLE_SHUTDOWN_MS = 10 * 60_000;
/** Pyright on a large repository can take tens of seconds to index on first use. */
const REQUEST_TIMEOUT_MS = 60_000;

interface ServeAnswer {
  readonly id: number;
  readonly result?: {
    readonly server: string | null;
    readonly locations: ReadonlyArray<{ file: string; line: number; character: number }>;
  };
  readonly error?: string;
}

interface ServeProcess {
  readonly request: (input: {
    file: string;
    line: number;
    character: number;
  }) => Promise<NonNullable<ServeAnswer["result"]>>;
  readonly stop: () => void;
}

/** Starts `omp lsp-serve` for one workspace root and correlates answers by id. */
export function startServeProcess(command: string, cwd: string, onExit: () => void): ServeProcess {
  const child = NodeChildProcess.spawn(command, ["lsp-serve", "--cwd", cwd], {
    cwd,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map<
    number,
    { resolve: (value: NonNullable<ServeAnswer["result"]>) => void; reject: (error: Error) => void }
  >();
  let nextId = 1;
  let buffered = "";
  let exited = false;
  const failAll = (error: Error) => {
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffered += chunk;
    let newline = buffered.indexOf("\n");
    while (newline !== -1) {
      const line = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      newline = buffered.indexOf("\n");
      let answer: ServeAnswer;
      try {
        answer = JSON.parse(line) as ServeAnswer;
      } catch {
        continue;
      }
      const waiter = pending.get(answer.id);
      if (!waiter) continue;
      pending.delete(answer.id);
      if (answer.result) waiter.resolve(answer.result);
      else waiter.reject(new Error(answer.error ?? "The language server gave no answer."));
    }
  });
  const handleExit = () => {
    if (exited) return;
    exited = true;
    failAll(new Error("The code navigation process stopped."));
    onExit();
  };
  child.on("exit", handleExit);
  child.on("error", (error) => {
    failAll(new Error(`Could not start OMP for code navigation: ${error.message}`));
    handleExit();
  });
  return {
    request: (input) =>
      new Promise((resolve, reject) => {
        if (exited) {
          reject(new Error("The code navigation process stopped."));
          return;
        }
        const id = nextId++;
        const timer = setTimeout(() => {
          if (pending.delete(id)) reject(new Error("The language server took too long to answer."));
        }, REQUEST_TIMEOUT_MS);
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        child.stdin.write(`${JSON.stringify({ id, method: "definition", ...input })}\n`);
      }),
    stop: () => {
      if (exited) return;
      // Closing stdin lets lsp-serve shut its language servers down; kill if it lingers.
      child.stdin.end();
      setTimeout(() => {
        if (!exited) child.kill("SIGTERM");
      }, 5_000).unref();
    },
  };
}

/** The OMP launcher configured for T3's OMP provider, if one is set up. */
export function ompCommandFromSettings(settings: {
  readonly providerInstances: Readonly<
    Record<string, { readonly driver: string; readonly config?: unknown }>
  >;
}): string | null {
  for (const instance of Object.values(settings.providerInstances)) {
    if (instance.driver !== "acpRegistry") continue;
    const config = instance.config as { commandPath?: unknown; commandArgs?: unknown } | undefined;
    const commandPath = typeof config?.commandPath === "string" ? config.commandPath.trim() : "";
    const args = Array.isArray(config?.commandArgs) ? config.commandArgs : [];
    if (commandPath && args.includes("acp") && /(^|[\\/])(omp|launch\.sh)$/.test(commandPath)) {
      return commandPath;
    }
  }
  return null;
}

/**
 * The project a file outside the chat's folder belongs to: its nearest git root, where the
 * project's own language server is installed, or else the file's folder.
 */
export async function projectRootFor(file: string): Promise<string> {
  let dir = NodePath.dirname(file);
  for (;;) {
    const isRoot = await NodeFSP.stat(NodePath.join(dir, ".git")).then(
      () => true,
      () => false,
    );
    if (isRoot) return dir;
    const parent = NodePath.dirname(dir);
    if (parent === dir) return NodePath.dirname(file);
    dir = parent;
  }
}

export class CodeNavigation extends Context.Service<
  CodeNavigation,
  {
    readonly findDefinition: (
      input: ProjectFindDefinitionInput,
    ) => Effect.Effect<ProjectFindDefinitionResult, ProjectFindDefinitionError>;
  }
>()("t3/workspace/CodeNavigation") {}

export const layer = Layer.effect(
  CodeNavigation,
  Effect.gen(function* () {
    const workspacePaths = yield* WorkspacePaths.WorkspacePaths;
    const serverSettings = yield* ServerSettings.ServerSettingsService;
    const processes = new Map<
      string,
      { process: ServeProcess; idle: ReturnType<typeof setTimeout> }
    >();
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const entry of processes.values()) {
          clearTimeout(entry.idle);
          entry.process.stop();
        }
        processes.clear();
      }),
    );

    const processFor = (command: string, root: string): ServeProcess => {
      const existing = processes.get(root);
      const scheduleIdle = () =>
        setTimeout(() => {
          processes.get(root)?.process.stop();
          processes.delete(root);
        }, IDLE_SHUTDOWN_MS);
      if (existing) {
        clearTimeout(existing.idle);
        existing.idle = scheduleIdle();
        return existing.process;
      }
      const process = startServeProcess(command, root, () => {
        const entry = processes.get(root);
        if (entry?.process === process) {
          clearTimeout(entry.idle);
          processes.delete(root);
        }
      });
      processes.set(root, { process, idle: scheduleIdle() });
      return process;
    };

    const findDefinition = Effect.fn("CodeNavigation.findDefinition")(function* (
      input: ProjectFindDefinitionInput,
    ) {
      const fail = (detail: string) =>
        new ProjectFindDefinitionError({
          cwd: input.cwd,
          relativePath: input.relativePath,
          detail,
        });
      const settings = yield* serverSettings.getSettings.pipe(
        Effect.mapError(() => fail("T3's settings could not be read.")),
      );
      const command = ompCommandFromSettings(settings);
      if (command === null) {
        return yield* fail("Go to definition needs the OMP provider set up in T3.");
      }
      const requested = input.relativePath.trim();
      const hostPath = requested.startsWith("~/")
        ? expandHomePath(requested, yield* HostProcess.HomeDirectory)
        : requested;
      if (isNetworkPath(hostPath)) {
        return yield* fail("Go to definition does not work on network paths.");
      }
      // A file opened by its full path, outside the chat's folder, uses its own repository.
      const target = NodePath.isAbsolute(hostPath)
        ? yield* Effect.promise(async () => {
            const file = NodePath.resolve(hostPath);
            return { root: await projectRootFor(file), file };
          })
        : yield* Effect.gen(function* () {
            const root = yield* workspacePaths
              .normalizeWorkspaceRoot(input.cwd)
              .pipe(Effect.mapError(() => fail("The workspace folder is not available.")));
            const resolved = yield* workspacePaths
              .resolveRelativePathWithinRoot({ workspaceRoot: root, relativePath: requested })
              .pipe(Effect.mapError(() => fail("The file is outside the workspace.")));
            return { root, file: resolved.absolutePath };
          });
      const process = processFor(command, target.root);
      const result = yield* Effect.tryPromise({
        try: () =>
          process.request({
            file: target.file,
            line: input.line,
            character: input.character,
          }),
        catch: (error) => fail(error instanceof Error ? error.message : String(error)),
      });
      return {
        server: result.server,
        locations: result.locations.map((location) => ({
          path: location.file,
          line: location.line,
          character: location.character,
        })),
      };
    });

    return CodeNavigation.of({ findDefinition });
  }),
);
