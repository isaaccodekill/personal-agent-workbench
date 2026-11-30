import type {
  CodeViewItem,
  File as FileInstance,
  PostRenderPhase,
  TokenEventBase,
} from "@pierre/diffs";

import { StyledDiffCodeView } from "~/components/diffs/StyledDiffCodeView";
import { useClientSettings } from "~/hooks/useSettings";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { resolveDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

import { FILE_LINK_REVEAL_UNSAFE_CSS } from "./fileSurfaceChrome";

/**
 * A read-only source file in the same code view as diffs, so it has the same find panel
 * (Cmd/Ctrl+F). The `file-preview-virtualizer` class marks the scroll container that line
 * reveals look for.
 */
export default function ReadOnlyCodeView(props: {
  readonly name: string;
  readonly text: string;
  readonly cacheKey?: string;
  readonly onPostRender?: (
    node: HTMLElement,
    instance: FileInstance<undefined, undefined>,
    phase: PostRenderPhase,
  ) => void;
  readonly wordWrap?: boolean;
  /** Token clicks, e.g. Cmd-click for go to definition. */
  readonly onTokenClick?: (token: TokenEventBase, event: MouseEvent) => void;
}) {
  const resolvedTheme = useRenderedAppearance();
  const defaultWordWrap = useClientSettings((settings) => settings.wordWrap);
  const wordWrap = props.wordWrap ?? defaultWordWrap;
  const items: CodeViewItem<undefined>[] = [
    {
      id: props.name,
      type: "file",
      file: {
        name: props.name,
        contents: props.text,
        ...(props.cacheKey ? { cacheKey: props.cacheKey } : {}),
      },
    },
  ];
  const { onPostRender, onTokenClick } = props;
  return (
    <StyledDiffCodeView
      key={`${props.name}:${resolvedTheme}`}
      className="file-preview-virtualizer min-h-0 flex-1 overflow-auto"
      items={items}
      unsafeCSSExtra={FILE_LINK_REVEAL_UNSAFE_CSS}
      options={{
        disableFileHeader: true,
        stickyHeaders: false,
        overflow: wordWrap ? "wrap" : "scroll",
        theme: resolveDiffThemeName(resolvedTheme),
        preferredHighlighter: PREFERRED_HIGHLIGHTER,
        themeType: resolvedTheme,
        ...(onTokenClick
          ? {
              onTokenClick: (token: unknown, event: MouseEvent) =>
                onTokenClick(token as TokenEventBase, event),
            }
          : {}),
        ...(onPostRender
          ? {
              onPostRender: (node: HTMLElement, instance: unknown, phase: PostRenderPhase) =>
                onPostRender(node, instance as FileInstance<undefined, undefined>, phase),
            }
          : {}),
      }}
    />
  );
}
