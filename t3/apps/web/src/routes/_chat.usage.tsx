import { createFileRoute } from "@tanstack/react-router";

import { TaskUsagePage } from "../components/usage/TaskUsagePage";

export const Route = createFileRoute("/_chat/usage")({
  component: TaskUsagePage,
});
