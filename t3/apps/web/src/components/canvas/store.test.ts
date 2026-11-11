import { expect, it } from "vite-plus/test";
import { useCanvasStore } from "./store";
import { emptyCanvas } from "./document";

it("isolates conversations and keeps revisions increasing through undo and reload", async () => {
  useCanvasStore.setState({ documents: {}, history: {} });
  const store = useCanvasStore.getState();
  store.update("env:one", { ...emptyCanvas, title: "First" });
  store.update("env:two", { ...emptyCanvas, title: "Other" });
  store.update("env:one", { ...useCanvasStore.getState().documents["env:one"]!, title: "Second" });
  store.undo("env:one");
  expect(useCanvasStore.getState().documents["env:one"]).toMatchObject({
    title: "First",
    revision: 3,
  });
  expect(useCanvasStore.getState().documents["env:two"]?.title).toBe("Other");
  expect(() => store.update("env:one", { ...emptyCanvas, revision: 2 })).toThrow("changed");
  await useCanvasStore.persist.rehydrate();
  expect(useCanvasStore.getState().documents["env:one"]?.revision).toBe(3);
});
