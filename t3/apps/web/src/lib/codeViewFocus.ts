/**
 * Whether a key event comes from inside a rendered code surface (a diff, or a file preview
 * or editor). Those surfaces own find (Cmd/Ctrl+F) for the code they show, so chat shortcuts
 * that would steal the key, such as find in thread, must let it through.
 */
export function isCodeViewEvent(event: Pick<Event, "composedPath">): boolean {
  return event
    .composedPath()
    .some(
      (node) =>
        node instanceof Element &&
        (node.localName === "diffs-container" ||
          node.classList.contains("diff-render-surface") ||
          node.classList.contains("file-preview-virtualizer")),
    );
}
