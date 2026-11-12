import { useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { Atom, AsyncResult } from "effect/reactivity";
import { WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { BarChart3Icon, ArrowRightIcon, RefreshCwIcon, ClipboardCheckIcon } from "lucide-react";
import { connectionAtomRuntime } from "../../connection/runtime";
import { environmentPresentations } from "../../state/presentation";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { Button } from "../ui/button";
import { UsagePage } from "./UsagePage";
import { UsageWorkView } from "./UsageWorkView";
import { UsageImprovements } from "./UsageImprovements";
import { workInsights, workKey, type UsageWork } from "./workInsights";

const query = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "usage:tasks",
  tag: WS_METHODS.taskUsage,
});
const usageAtom = Atom.family((window: string) =>
  Atom.make((get) => {
    const input = JSON.parse(window) as { since: string; until: string };
    return [...get(environmentPresentations.presentationsAtom)].map(
      ([environmentId, presentation]) => ({
        environmentId,
        label: presentation.entry.target.label,
        connected: presentation.connection.phase === "connected",
        result:
          presentation.connection.phase === "connected"
            ? get(query({ environmentId, input }))
            : null,
      }),
    );
  }),
);
type View = "overview" | "work" | "improvements";
export function TaskUsagePage() {
  const [view, setView] = useState<View>("overview");
  const [period, setPeriod] = useState(7);
  const [now, setNow] = useState(() => Date.now());
  const [selected, setSelected] = useState<string | null>(null);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - period + 1);
  const states = useAtomValue(
    usageAtom(JSON.stringify({ since: start.toISOString(), until: new Date(now).toISOString() })),
  );
  const work: UsageWork[] = states.flatMap((s) =>
    s.result && AsyncResult.isSuccess(s.result)
      ? s.result.value.work.map((r) => ({
          ...r,
          environmentId: s.environmentId,
          environmentLabel: s.label,
        }))
      : [],
  );
  const loading = states.some((s) => s.result?.waiting);
  const incomplete = states.some(
    (s) =>
      !s.connected ||
      (s.result && AsyncResult.isFailure(s.result)) ||
      (s.result && AsyncResult.isSuccess(s.result) && s.result.value.partial),
  );
  const unlinked = states.reduce(
    (n, s) =>
      n + (s.result && AsyncResult.isSuccess(s.result) ? s.result.value.unlinkedShadowReviews : 0),
    0,
  );
  const insights = workInsights(work);
  const openEvidence = (row: UsageWork) => {
    setSelected(workKey(row));
    setView("work");
  };
  return (
    <AppRouteModal label="Usage" fullScreen>
      <header className="flex shrink-0 flex-wrap items-center gap-4 border-b px-5 py-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <BarChart3Icon className="size-4 text-muted-foreground" />
          Usage
        </div>
        <nav
          aria-label="Usage views"
          className="order-last flex w-full flex-wrap gap-1 sm:order-none sm:w-auto sm:flex-1"
        >
          {(
            [
              ["overview", "Overview"],
              ["work", "Work"],
              ["improvements", "Improvements"],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={view === id ? "secondary" : "ghost"}
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              {label}
            </Button>
          ))}
        </nav>
        <div className="ml-auto">
          <AppRouteModalClose />
        </div>
      </header>
      {view === "overview" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-5 py-3 text-sm">
            <span className="text-muted-foreground">
              Your overall usage and allowance. Explore individual requests in Work.
            </span>
            <Button variant="ghost" size="sm" onClick={() => setView("work")}>
              Explore work <ArrowRightIcon className="size-3.5" />
            </Button>
          </div>
          <UsagePage embedded />
        </>
      ) : (
        <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-6xl space-y-6 px-5 py-7 sm:px-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="mb-2 text-xs text-muted-foreground">
                  USAGE / {view === "work" ? "WORK" : "IMPROVEMENTS"}
                </p>
                <h1 className="text-2xl font-medium tracking-tight">
                  {view === "work" ? "Where the effort goes" : "Make the next run better"}
                </h1>
                <p className="mt-2 max-w-xl text-sm text-muted-foreground">
                  {view === "work"
                    ? "Follow a request from agent activity to tool calls and Shadow reviews."
                    : "Patterns from your recorded work, with evidence and a specific change to investigate."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1" aria-label="Work date range">
                {[
                  { days: 1, label: "Today" },
                  { days: 7, label: "7 days" },
                  { days: 30, label: "30 days" },
                ].map((p) => (
                  <Button
                    key={p.days}
                    size="sm"
                    variant={period === p.days ? "secondary" : "ghost"}
                    aria-pressed={period === p.days}
                    onClick={() => {
                      setPeriod(p.days);
                      setNow(Date.now());
                      setSelected(null);
                    }}
                  >
                    {p.label}
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Refresh work"
                  onClick={() => setNow(Date.now())}
                >
                  <RefreshCwIcon className="size-4" />
                </Button>
              </div>
            </div>
            {loading && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading saved activity…
              </p>
            )}
            {incomplete && (
              <div
                role="status"
                className="rounded-lg border border-border p-3 text-sm text-muted-foreground"
              >
                Some environments or records could not be read, or the result limit was reached.
                This view is partial. Try a shorter date range or refresh after reconnecting.
              </div>
            )}
            {unlinked > 0 && (
              <p className="text-xs text-muted-foreground">
                {unlinked} completed Shadow reviews could not be linked to a request in this period.
                They are excluded from the request breakdown.
              </p>
            )}
            {view === "work" ? (
              <UsageWorkView
                work={work}
                reportWindow={{
                  since: start.toISOString(),
                  until: new Date(now).toISOString(),
                  partial: incomplete || loading,
                  unlinkedShadowReviews: unlinked,
                }}
                selected={selected}
                onSelect={setSelected}
                onImprovements={() => setView("improvements")}
              />
            ) : (
              <UsageImprovements insights={insights} onEvidence={openEvidence} />
            )}
            <footer className="flex items-start gap-2 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
              <ClipboardCheckIcon className="mt-0.5 size-3.5 shrink-0" />
              <p>
                Uses saved activity, without extra model calls. Times use{" "}
                {new Intl.DateTimeFormat().resolvedOptions().timeZone}. Requests are included by
                completion time, or request time while unfinished. Model-level request costs and
                per-tool token attribution are not available in these records.
              </p>
            </footer>
          </div>
        </div>
      )}
    </AppRouteModal>
  );
}
