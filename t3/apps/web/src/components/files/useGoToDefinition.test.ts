import { describe, expect, it } from "vite-plus/test";

import { definitionTarget, diffTokenFile, pickDefinition } from "./useGoToDefinition";

const cwd = "/repo";

describe("go to definition", () => {
  it("opens a workspace definition by its workspace path, and anything else by its absolute path", () => {
    expect(definitionTarget({ path: "/repo/src/a.ts", line: 4, character: 2 }, cwd)).toEqual({
      path: "src/a.ts",
      line: 4,
    });
    expect(
      definitionTarget({ path: "/usr/lib/python3/typing.pyi", line: 9, character: 0 }, cwd),
    ).toEqual({ path: "/usr/lib/python3/typing.pyi", line: 9 });
  });

  it("prefers the project's own definition over a dependency's copy", () => {
    const fromDependency = { path: "/repo/node_modules/rxjs/index.d.ts", line: 1, character: 0 };
    const fromProject = { path: "/repo/src/streams.ts", line: 30, character: 6 };
    expect(pickDefinition([fromDependency, fromProject], cwd)).toBe(fromProject);
    expect(pickDefinition([fromDependency], cwd)).toBe(fromDependency);
    expect(pickDefinition([], cwd)).toBeUndefined();
  });

  it("looks up only the new side of a diff, which matches the file on disk", () => {
    expect(diffTokenFile({ side: "additions" }, { name: "src/a.ts", type: "change" })).toBe(
      "src/a.ts",
    );
    expect(diffTokenFile({ side: "deletions" }, { name: "src/a.ts", type: "change" })).toBeNull();
    expect(diffTokenFile({ side: "additions" }, { name: "src/a.ts", type: "deleted" })).toBeNull();
  });
});
