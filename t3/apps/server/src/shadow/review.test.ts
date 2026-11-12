// @effect-diagnostics nodeBuiltinImport:off - Real Git fixtures exercise snapshot boundaries.
import { expect, it } from "@effect/vitest";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import { captureSnapshot, parseReview, reviewFingerprint } from "./review.ts";

it("captures staged, unstaged, untracked, and committed changes without reading symlink targets", async () => {
  const cwd = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "shadow-snapshot-"));
  const exec = NodeUtil.promisify(NodeChildProcess.execFile);
  const git = (...args: string[]) => exec("git", ["-C", cwd, ...args]);
  try {
    await git("init");
    await NodeFSP.writeFile(NodePath.join(cwd, "code.ts"), "export const value = 1;\n");
    await git("add", ".");
    await git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "base");
    const base = await captureSnapshot(cwd, "");
    expect(base.source).toBe("");
    await NodeFSP.writeFile(NodePath.join(cwd, "code.ts"), "export const value = 2;\n");
    await git("add", ".");
    await NodeFSP.writeFile(NodePath.join(cwd, "new.ts"), "export const extra = 3;\n");
    await NodeFSP.symlink("/etc/hosts", NodePath.join(cwd, "outside"));
    const changed = await captureSnapshot(cwd, base.head);
    expect(changed.source).toContain("+export const value = 2");
    expect(changed.source).toContain("export const extra = 3");
    expect(changed.source).not.toContain("localhost");
    expect(changed.truncated).toBe(true);
    await git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-m",
      "change",
    );
    expect((await captureSnapshot(cwd, base.head)).fingerprint).toBe(changed.fingerprint);
    await NodeFSP.writeFile(NodePath.join(cwd, "code.ts"), "x".repeat(60_000));
    const large = await captureSnapshot(cwd, base.head);
    expect(large.source.length).toBeLessThanOrEqual(48_000);
    expect(large.truncated).toBe(true);
  } finally {
    await NodeFSP.rm(cwd, { recursive: true, force: true });
  }
});

it("rejects malformed or oversized findings instead of silently reporting a clean review", () => {
  expect(
    parseReview('```json\n{"summary":"No issues in the supplied diff.","findings":[]}\n```')
      .findings,
  ).toEqual([]);
  expect(() => parseReview("Looks fine")).toThrow();
  expect(() => parseReview('{"summary":"Done"}')).toThrow();
  expect(() =>
    parseReview(
      JSON.stringify({
        summary: "Done",
        findings: [{ severity: "critical", title: "x", detail: "x", location: "x" }],
      }),
    ),
  ).toThrow();
});

it("invalidates review reuse when requirements or review priorities change", () => {
  const base = reviewFingerprint("same diff", "original objective", "security");
  expect(reviewFingerprint("same diff", "original objective", "security")).toBe(base);
  expect(reviewFingerprint("same diff", "corrected objective", "security")).not.toBe(base);
  expect(reviewFingerprint("same diff", "original objective", "performance")).not.toBe(base);
});
