// @effect-diagnostics nodeBuiltinImport:off - The fake omp below is a plain script on disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "@effect/vitest";

import { ompCommandFromSettings, projectRootFor, startServeProcess } from "./CodeNavigation.ts";

it("looks up a file outside the chat's folder in its own repository", async () => {
  const dir = await NodeFSP.realpath(
    await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-project-root-")),
  );
  try {
    const repo = NodePath.join(dir, "repo");
    await NodeFSP.mkdir(NodePath.join(repo, ".git"), { recursive: true });
    await NodeFSP.mkdir(NodePath.join(repo, "src", "deep"), { recursive: true });
    await NodeFSP.mkdir(NodePath.join(dir, "loose"), { recursive: true });
    assert.strictEqual(await projectRootFor(NodePath.join(repo, "src", "deep", "a.ts")), repo);
    assert.strictEqual(
      await projectRootFor(NodePath.join(dir, "loose", "b.ts")),
      NodePath.join(dir, "loose"),
    );
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

it("finds the OMP launcher among provider instances", () => {
  assert.strictEqual(
    ompCommandFromSettings({
      providerInstances: {
        codex: { driver: "codex", config: { binaryPath: "/usr/bin/codex" } },
        acpRegistry_omp: {
          driver: "acpRegistry",
          config: { commandPath: "/work/runtime/omp/launch.sh", commandArgs: ["acp"] },
        },
      },
    }),
    "/work/runtime/omp/launch.sh",
  );
  assert.strictEqual(
    ompCommandFromSettings({
      providerInstances: {
        other: {
          driver: "acpRegistry",
          config: { commandPath: "/bin/gemini", commandArgs: ["acp"] },
        },
      },
    }),
    null,
  );
});

it("matches answers to requests by id, even out of order", async () => {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-code-navigation-"));
  try {
    // Answers the second request first, then the first, as concurrent lookups can.
    const fake = NodePath.join(dir, "omp");
    await NodeFSP.writeFile(
      fake,
      [
        "#!/usr/bin/env node",
        "let buffered = '';",
        "const requests = [];",
        "process.stdin.on('data', (chunk) => {",
        "  buffered += chunk;",
        "  const lines = buffered.split('\\n');",
        "  buffered = lines.pop();",
        "  for (const line of lines) requests.push(JSON.parse(line));",
        "  if (requests.length < 2) return;",
        "  for (const request of requests.reverse()) {",
        "    const locations = [{ file: request.file, line: request.line + 1, character: 0 }];",
        "    process.stdout.write(JSON.stringify({ id: request.id, result: { server: 'fake', locations } }) + '\\n');",
        "  }",
        "});",
      ].join("\n"),
      { mode: 0o755 },
    );
    let markExited = () => {};
    const exited = new Promise<void>((resolve) => {
      markExited = resolve;
    });
    const process = startServeProcess(fake, dir, () => markExited());
    const [first, second] = await Promise.all([
      process.request({ file: "a.ts", line: 1, character: 0 }),
      process.request({ file: "b.ts", line: 5, character: 0 }),
    ]);
    assert.deepStrictEqual(first.locations, [{ file: "a.ts", line: 2, character: 0 }]);
    assert.deepStrictEqual(second.locations, [{ file: "b.ts", line: 6, character: 0 }]);
    process.stop();
    // Closing stdin ends the fake, as it ends lsp-serve.
    await exited;
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

it("fails pending requests when the process cannot start", async () => {
  const process = startServeProcess("/nonexistent/omp", NodeOS.tmpdir(), () => {});
  const error = await process.request({ file: "a.ts", line: 1, character: 0 }).then(
    () => null,
    (cause: Error) => cause.message,
  );
  assert.match(error ?? "", /Could not start OMP|stopped/);
});
