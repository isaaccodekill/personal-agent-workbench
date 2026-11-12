import { toastManager } from "./ui/toast";

export function completionPreview(message: { role: string; text: string } | null): string {
  if (message?.role !== "assistant") return "Work finished. Open the chat to see the result.";
  const text = message.text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*#`_>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.slice(0, 240) : "Work finished. Open the chat to see the result.";
}

export function showCompletionNotification(input: {
  title: string;
  description: string;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  const id = toastManager.add({
    type: "success",
    title: input.title,
    description: input.description,
    timeout: 12000,
    ...(input.onRemove ? { onRemove: input.onRemove } : {}),
    data: {
      hideCopyButton: true,
      completionCard: {
        onOpen: () => {
          toastManager.close(id);
          input.onOpen();
        },
      },
    },
  });
  return id;
}
