import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDownIcon, ChevronRightIcon, CopyIcon } from "lucide-react";
import { Button } from "../ui/button";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Input } from "../ui/input";
import { workKey, workTokens, workCategory, toolFailed, type UsageWork } from "./workInsights";

const usageNumber = (n: number) => n.toLocaleString();
const usageMoney = (n: number) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  }).format(n);
const duration = (ms: number | null) =>
  ms === null
    ? "Not recorded"
    : ms < 1000
      ? "<1s"
      : ms < 60000
        ? `${Math.round(ms / 1000)}s`
        : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
const friendlyTool = (name: string) =>
  ({
    command_execution: "Shell",
    file_change: "File edits",
    file_search: "File search",
    web_search: "Web search",
    dynamic_tool: "Other tools",
  })[name] ?? name;
export function UsageWorkView({
  work,
  selected,
  onSelect,
  onImprovements,
  reportWindow,
}: {
  reportWindow: { since: string; until: string; partial: boolean; unlinkedShadowReviews: number };
  work: readonly UsageWork[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  onImprovements: () => void;
}) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: "work details",
    onError: () => setCopyError(true),
  });
  const filtered = work.filter(
    (r) =>
      !query ||
      `${r.request} ${r.threadTitle} ${r.model}`.toLowerCase().includes(query.toLowerCase()),
  );
  const focused = work.find((r) => workKey(r) === selected);
  const rows = [...filtered].sort((a, b) => workTokens(b) - workTokens(a));
  const main = filtered.reduce((n, r) => n + r.inputTokens + r.outputTokens, 0);
  const shadow = filtered.reduce((n, r) => n + r.shadowInput + r.shadowOutput, 0);
  const tools = filtered.flatMap((r) => r.tools);
  const categories = [...new Set(filtered.map((r) => workCategory(r.request)))]
    .map((name) => ({
      name,
      value: filtered
        .filter((r) => workCategory(r.request) === name)
        .reduce((n, r) => n + workTokens(r), 0),
    }))
    .sort((a, b) => b.value - a.value);
  const groups = [...new Set(tools.map((t) => t.name))]
    .map((name) => ({
      name: friendlyTool(name),
      value: tools.filter((t) => t.name === name).length,
    }))
    .sort((a, b) => b.value - a.value);
  const complete = filtered.filter((r) => r.usageComplete && r.subagents === 0).length;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <Input
            aria-label="Search requests"
            placeholder="Find a workflow, e.g. start Docker…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowAll(false);
              onSelect(null);
            }}
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setCopyError(false);
            copyToClipboard(
              JSON.stringify(
                {
                  schemaVersion: 1,
                  period: reportWindow,
                  dataThrough: reportWindow.until,
                  scope: focused ? "selected request" : "filtered requests in selected period",
                  search: query,
                  units: {
                    tokens: "tokens",
                    duration: "milliseconds",
                    outputSize: "characters",
                    cost: "USD",
                  },
                  limitations: [
                    "Main-agent cost and per-tool token attribution are unavailable.",
                    "Missing usage is not zero. Subagent usage is not separately attributed.",
                    "Request text is limited to 4000 characters; tool titles to 300. Raw inputs and outputs are not included.",
                    "These are saved tool spans, not OpenTelemetry or individual model-request traces.",
                    "Reported Shadow cost is not a subscription charge.",
                  ],
                  requests: (focused ? [focused] : filtered).map((r) => ({
                    ...r,
                    suggestedCategory: workCategory(r.request),
                    mainCostUsd: null,
                    tools: r.tools.map((t) => ({ ...t, costUsd: null, tokens: null })),
                  })),
                },
                null,
                2,
              ),
            );
          }}
        >
          <CopyIcon className="size-3.5" />
          {isCopied ? "Copied" : focused ? "Copy request JSON" : "Copy JSON"}
        </Button>
      </div>
      {copyError && (
        <p role="alert" className="text-sm text-destructive">
          Could not copy. Please try again.
        </p>
      )}
      {focused ? (
        <>
          <Button variant="ghost" size="sm" onClick={() => onSelect(null)}>
            ← Back to overview
          </Button>
          <div className="rounded-xl border">
            <RequestRow row={focused} expanded onToggle={() => onSelect(null)} />
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Metric
              label="Recorded tokens"
              value={usageNumber(main + shadow)}
              note={`${complete} of ${filtered.length} requests have complete main-agent usage`}
            />
            <Metric
              label="Tool calls"
              value={usageNumber(tools.length)}
              note={`${tools.filter((t) => toolFailed(t.status)).length} failed · ${filtered.length} requests`}
            />
            <Metric
              label="Shadow tokens"
              value={usageNumber(shadow)}
              note={`${filtered.reduce((n, r) => n + r.shadowReviews, 0)} completed reviews`}
            />
            <Metric
              label="Shadow reported cost"
              value={usageMoney(filtered.reduce((n, r) => n + r.shadowCost, 0))}
              note="Main-agent cost unavailable"
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <BarChart
              title="Which work uses tokens?"
              note="Recorded tokens · categories inferred from request wording"
              rows={categories}
            />
            <BarChart
              title="Which tools get called?"
              note="Calls · select a request below to see its timeline"
              rows={groups.slice(0, 5)}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium">Requests to explore</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Highest recorded usage first. Missing usage can hide expensive work.
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={onImprovements}>
              Improvements <ChevronRightIcon className="size-3.5" />
            </Button>
          </div>
          <div className="divide-y rounded-xl border">
            {(showAll ? rows : rows.slice(0, 5)).map((r) => (
              <button
                type="button"
                key={workKey(r)}
                onClick={() => onSelect(workKey(r))}
                className="flex w-full items-center gap-4 p-4 text-left hover:bg-muted/30"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.request}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {r.tools.length} calls · {duration(r.durationMs)}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs tabular-nums">
                  {workTokens(r) ? usageNumber(workTokens(r)) + " tokens" : "Not recorded"}
                  <span className="block text-muted-foreground">
                    {r.usageComplete ? "Recorded" : "Partial"}
                  </span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
            {!rows.length && (
              <p className="p-8 text-center text-sm text-muted-foreground">
                No matching requests. Try a different search or date range.
              </p>
            )}
          </div>
          {rows.length > 5 && (
            <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `Show all ${rows.length} requests`}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
function BarChart({
  title,
  note,
  rows,
}: {
  title: string;
  note: string;
  rows: { name: string; value: number }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="rounded-xl border p-5">
      <h2 className="text-sm font-medium">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      <div className="mt-6 space-y-4">
        {rows.map((r) => (
          <div key={r.name}>
            <div className="mb-1.5 flex justify-between gap-3 text-xs">
              <span className="truncate">{r.name}</span>
              <span className="tabular-nums">
                {r.value === 0 ? "None recorded" : usageNumber(r.value)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground/60"
                style={{ width: `${(r.value / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
        {!rows.length && <p className="text-sm text-muted-foreground">No activity recorded.</p>}
      </div>
    </section>
  );
}
function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-2 text-lg font-medium tracking-tight tabular-nums sm:text-2xl">{value}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{note}</p>
    </div>
  );
}
function RequestRow({
  row,
  expanded,
  onToggle,
}: {
  row: UsageWork;
  expanded: boolean;
  onToggle: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex w-full flex-wrap items-start gap-3 p-4 text-left hover:bg-muted/30"
      >
        {expanded ? (
          <ChevronDownIcon className="mt-1 size-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRightIcon className="mt-1 size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium">{row.request}</span>
          <span className="mt-1 block truncate text-xs text-muted-foreground">
            {row.threadTitle} · {row.environmentLabel}
          </span>
          <span className="mt-2 block text-xs text-muted-foreground">
            {workCategory(row.request)} · {new Date(row.startedAt).toLocaleDateString()} ·{" "}
            {row.status} · {row.tools.length} calls · {duration(row.durationMs)}
          </span>
        </span>
        <span className="ml-7 w-full text-left sm:ml-0 sm:w-auto sm:shrink-0 sm:text-right">
          <span className="block text-sm tabular-nums">
            {workTokens(row) > 0 ? `${usageNumber(workTokens(row))} tokens` : "Usage unavailable"}
          </span>
          <span className="mt-1 block text-xs text-muted-foreground">
            {row.usageComplete ? "Recorded" : "Partial"}
            {row.shadowReviews ? ` · Shadow ${usageMoney(row.shadowCost)}` : ""}
          </span>
        </span>
      </button>
      {expanded && (
        <div className="space-y-4 border-t bg-muted/15 p-4 sm:px-8">
          <blockquote className="whitespace-pre-wrap break-words border-l-2 border-border pl-3 text-sm leading-relaxed">
            {row.request}
          </blockquote>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium">Main agent · {row.model}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {row.inputTokens + row.outputTokens > 0
                  ? `${usageNumber(row.inputTokens)} input · ${usageNumber(row.outputTokens)} output`
                  : "Token usage not reported"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {row.providerTurns} provider turns · {row.subagents} subagents observed. Main-agent
                cost unavailable; subagent tokens are not separately attributed.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-medium">Shadow</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {row.shadowReviews
                  ? `${usageNumber(row.shadowInput)} input · ${usageNumber(row.shadowOutput)} output · ${usageMoney(row.shadowCost)}`
                  : "No completed review linked to this request"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Reported costs are not subscription charges.
              </p>
            </div>
          </div>
          <CostEstimate row={row} />
          <h3 className="text-sm font-medium">Tool timeline</h3>
          <p className="text-xs text-muted-foreground">
            Offsets from request start. Bars use recorded timestamps; missing timings are left
            blank. Tool costs are not separately attributed.
          </p>
          {row.tools.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No tool calls recorded for this request.
            </p>
          ) : (
            <ol className="divide-y divide-border rounded-lg border border-border">
              {(showAll ? row.tools : row.tools.slice(0, 12)).map((t) => (
                <li key={t.id} className="flex flex-wrap items-start gap-2 px-3 py-2.5 text-xs">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{t.title}</span>
                    <span className="mt-1 block text-muted-foreground">
                      {friendlyTool(t.name)} · {t.status}
                      {t.repeated ? " · repeated input" : ""}
                    </span>
                  </span>
                  <span className="w-full" aria-label="Recorded tool span">
                    {t.startedAt && row.durationMs && row.durationMs > 0 ? (
                      <span className="block h-1.5 overflow-hidden rounded bg-muted">
                        <span
                          className="block h-full rounded bg-foreground/50"
                          style={{
                            marginLeft: `${Math.max(0, Math.min(99, ((Date.parse(t.startedAt) - Date.parse(row.startedAt)) / row.durationMs) * 100))}%`,
                            width: `${Math.max(0.5, Math.min(100, ((t.durationMs ?? 0) / row.durationMs) * 100))}%`,
                            maxWidth: "100%",
                          }}
                        />
                      </span>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground">
                    {t.startedAt
                      ? `+${duration(Math.max(0, Date.parse(t.startedAt) - Date.parse(row.startedAt)))} · `
                      : ""}
                    {duration(t.durationMs)} · {usageNumber(t.outputChars)} chars
                  </span>
                </li>
              ))}
            </ol>
          )}
          {row.tools.length > 12 && (
            <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer calls" : `Show all ${row.tools.length} calls`}
            </Button>
          )}
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: row.environmentId, threadId: row.threadId }}
            className="inline-block text-sm underline underline-offset-4"
          >
            Open source conversation
          </Link>
        </div>
      )}
    </div>
  );
}

function CostEstimate({ row }: { row: UsageWork }) {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const valid =
    input.trim() !== "" &&
    output.trim() !== "" &&
    Number.isFinite(Number(input)) &&
    Number.isFinite(Number(output)) &&
    Number(input) >= 0 &&
    Number(output) >= 0;
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm">Estimate main-agent cost</summary>
      <p className="my-3 text-xs text-muted-foreground">
        Enter your model’s USD rates per million tokens. This is a scenario estimate for recorded
        tokens, not a bill. Cache discounts and unrecorded usage are excluded.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          Input / 1M tokens
          <Input
            aria-label="Input price per million tokens"
            type="number"
            min="0"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <label className="text-xs">
          Output / 1M tokens
          <Input
            aria-label="Output price per million tokens"
            type="number"
            min="0"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
          />
        </label>
      </div>
      <p className="mt-3 text-sm" role="status">
        {valid && row.inputTokens + row.outputTokens > 0
          ? `${usageMoney((row.inputTokens * Number(input) + row.outputTokens * Number(output)) / 1000000)} estimated${row.usageComplete ? "" : " · partial usage"}`
          : "Enter both rates. Recorded tokens are required."}
      </p>
    </details>
  );
}
