import { save } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useMemo, useState } from "react";
import { Card } from "../components/card";
import { Page } from "../components/page";
import { TimeRangeSelector } from "../components/time-range-selector";
import { useCommand } from "../hooks/use-command";
import { COLORS } from "../lib/colors";
import { formatDuration } from "../lib/format";
import {
  focusByGroup,
  focusSessionsDetail,
  focusSummary,
  listFocusGroups,
  saveTextFile,
  summarizeReport,
} from "../lib/ipc";
import { resolveRangeBounds, type CustomRange, type RangeKey } from "../lib/range";
import {
  FORMAT_EXT,
  SESSION_COLUMNS,
  serialize,
  type ColumnDef,
  type ReportFormat,
  type ReportInput,
} from "../lib/report";
import { useUiState } from "../lib/ui-state";

const SESSION_LIMIT = 5000;

const FORMATS: { value: ReportFormat; label: string }[] = [
  { value: "csv", label: "CSV" },
  { value: "markdown", label: "Markdown" },
  { value: "json", label: "JSON" },
];

const DEFAULT_ENABLED_COLS = SESSION_COLUMNS.filter((c) => c.default).map((c) => c.key);

export function ReportView() {
  const { state, setReport } = useUiState();
  const { rangeKey, custom, format } = state.report;
  const sections = state.report.sections;
  const enabledCols = new Set(
    state.report.enabledCols.length > 0 ? state.report.enabledCols : DEFAULT_ENABLED_COLS,
  );
  const excludedGroups = new Set(state.report.excludedGroups);
  const bounds = resolveRangeBounds(rangeKey, custom);

  const [status, setStatus] = useState<string | undefined>();
  const [summary, setSummary] = useState<string | undefined>();
  const [summarizing, setSummarizing] = useState(false);
  const [prompt, setPrompt] = useState(
    "Summarize this activity report: highlight where time went and any notable patterns.",
  );

  const selectRange = (k: RangeKey, c?: CustomRange) => setReport({ rangeKey: k, custom: c });
  const setFormat = (v: ReportFormat) => setReport({ format: v });
  const setSections = (updater: (s: typeof sections) => typeof sections) =>
    setReport({ sections: updater(sections) });

  const { data: sessions } = useCommand(
    () => focusSessionsDetail(bounds.from, bounds.to, SESSION_LIMIT),
    [rangeKey, custom],
  );
  const { data: byApp } = useCommand(
    () => focusSummary(bounds.from, bounds.to, 100),
    [rangeKey, custom],
  );
  const { data: byGroup } = useCommand(
    () => focusByGroup(bounds.from, bounds.to),
    [rangeKey, custom],
  );
  const { data: groups } = useCommand(() => listFocusGroups(), []);

  const columns: ColumnDef[] = useMemo(
    () => SESSION_COLUMNS.filter((c) => enabledCols.has(c.key)),
    [enabledCols],
  );

  // Group names present, for the include/exclude filter ("Ungrouped" always possible).
  const groupNames = useMemo(() => {
    const names = new Set<string>(["Ungrouped"]);
    for (const g of groups ?? []) names.add(g.name);
    for (const s of sessions ?? []) names.add(s.groupName);
    return [...names];
  }, [groups, sessions]);

  const filteredSessions = useMemo(
    () => (sessions ?? []).filter((s) => !excludedGroups.has(s.groupName)),
    [sessions, excludedGroups],
  );

  const truncated = (sessions?.length ?? 0) >= SESSION_LIMIT;

  const reportInput: ReportInput = useMemo(
    () => ({
      from: bounds.from,
      to: bounds.to,
      sessions: filteredSessions,
      byApp: byApp ?? [],
      byGroup: byGroup ?? [],
      columns,
      sections,
      truncated,
    }),
    [bounds.from, bounds.to, filteredSessions, byApp, byGroup, columns, sections, truncated],
  );

  const toggleCol = (key: string) => {
    const next = new Set(enabledCols);
    next.has(key) ? next.delete(key) : next.add(key);
    setReport({ enabledCols: [...next] });
  };

  const toggleGroup = (name: string) => {
    const next = new Set(excludedGroups);
    next.has(name) ? next.delete(name) : next.add(name);
    setReport({ excludedGroups: [...next] });
  };

  const flash = (msg: string) => {
    setStatus(msg);
    window.setTimeout(() => setStatus((s) => (s === msg ? undefined : s)), 3000);
  };

  const copy = async () => {
    try {
      await writeText(serialize(reportInput, format));
      flash("Copied to clipboard.");
    } catch (e) {
      flash(`Error: ${String(e)}`);
    }
  };

  const download = async () => {
    try {
      const ext = FORMAT_EXT[format];
      const path = await save({
        defaultPath: `activity-report.${ext}`,
        filters: [{ name: format.toUpperCase(), extensions: [ext] }],
      });
      if (!path) return;
      await saveTextFile(path, serialize(reportInput, format));
      flash("Saved.");
    } catch (e) {
      flash(`Error: ${String(e)}`);
    }
  };

  const runSummary = async () => {
    setSummarizing(true);
    setSummary(undefined);
    try {
      // Markdown gives the LLM the most legible structure.
      const text = serialize({ ...reportInput }, "markdown");
      setSummary(await summarizeReport(text, prompt));
    } catch (e) {
      setSummary(`Error: ${typeof e === "string" ? e : JSON.stringify(e)}`);
    } finally {
      setSummarizing(false);
    }
  };

  const sessionMax = Math.max(1, ...(byApp ?? []).map((r) => r.focusSecs));
  const groupMax = Math.max(1, ...(byGroup ?? []).map((r) => r.focusSecs));

  return (
    <Page
      title="Activity report"
      action={
        <div className="flex items-center gap-2">
          {status && <span className="text-xs text-neutral-400">{status}</span>}
          <TimeRangeSelector value={rangeKey} custom={custom} onChange={selectRange} />
        </div>
      }
    >
      <Card title="Report options">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="mb-1.5 text-xs uppercase tracking-wide text-neutral-500">Sections</p>
            <div className="flex flex-col gap-1.5">
              <Check
                label="Summary by app"
                checked={sections.byApp}
                onChange={(v) => setSections((s) => ({ ...s, byApp: v }))}
              />
              <Check
                label="Summary by group"
                checked={sections.byGroup}
                onChange={(v) => setSections((s) => ({ ...s, byGroup: v }))}
              />
              <Check
                label="Detailed sessions"
                checked={sections.sessions}
                onChange={(v) => setSections((s) => ({ ...s, sessions: v }))}
              />
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs uppercase tracking-wide text-neutral-500">
              Session columns
            </p>
            <div className="flex flex-col gap-1.5">
              {SESSION_COLUMNS.map((c) => (
                <Check
                  key={c.key}
                  label={c.label}
                  checked={enabledCols.has(c.key)}
                  onChange={() => toggleCol(c.key)}
                />
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs uppercase tracking-wide text-neutral-500">
              Include groups
            </p>
            <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
              {groupNames.map((name) => (
                <Check
                  key={name}
                  label={name}
                  checked={!excludedGroups.has(name)}
                  onChange={() => toggleGroup(name)}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#262626] pt-4">
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as ReportFormat)}
            className="rounded-lg border border-[#262626] bg-[#0f0f0f] px-2 py-1.5 text-sm text-neutral-200 outline-none focus:border-[#3b82f6]"
          >
            {FORMATS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <button
            onClick={copy}
            className="rounded-lg border border-[#262626] px-3 py-1.5 text-sm text-neutral-200 hover:bg-[#1c1c1c]"
          >
            Copy
          </button>
          <button
            onClick={download}
            className="rounded-lg bg-[#4f9dff] px-3 py-1.5 text-sm font-medium text-black"
          >
            Download
          </button>
        </div>
        {truncated && (
          <p className="mt-2 text-[11px] text-amber-500/80">
            Session list truncated at {SESSION_LIMIT} rows — narrow the range for a complete export.
          </p>
        )}
      </Card>

      <Card title="Summarize with LLM" className="mt-4">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-[#262626] bg-[#0f0f0f] px-2.5 py-1.5 text-sm text-neutral-200 outline-none focus:border-[#3b82f6]"
        />
        <div className="mt-2 flex items-center gap-3">
          <button
            onClick={runSummary}
            disabled={summarizing}
            className="rounded-lg border border-[#262626] px-3 py-1.5 text-sm text-neutral-200 hover:bg-[#1c1c1c] disabled:opacity-50"
          >
            {summarizing ? "Summarizing…" : "Summarize"}
          </button>
          <span className="text-[11px] text-neutral-600">
            Sends the Markdown report to the endpoint configured in Settings.
          </span>
        </div>
        {summary && (
          <div className="mt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-neutral-500">Summary</span>
              <button
                onClick={() => writeText(summary).then(() => flash("Summary copied."))}
                className="text-xs text-[#4f9dff] hover:underline"
              >
                Copy
              </button>
            </div>
            <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-[#262626] bg-[#0f0f0f] p-3 text-sm text-neutral-200">
              {summary}
            </pre>
          </div>
        )}
      </Card>

      {sections.byApp && (
        <Card title="Focus by app" className="mt-4">
          <SummaryList rows={(byApp ?? []).map((r) => ({ name: r.name, secs: r.focusSecs }))} max={sessionMax} color={COLORS.accent} />
        </Card>
      )}
      {sections.byGroup && (
        <Card title="Focus by group" className="mt-4">
          <SummaryList
            rows={(byGroup ?? []).map((r) => ({ name: r.name, secs: r.focusSecs, color: r.color }))}
            max={groupMax}
            color={COLORS.accent}
          />
        </Card>
      )}

      {sections.sessions && (
        <Card title={`Sessions (${filteredSessions.length})`} className="mt-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#141414]">
                <tr className="text-left text-xs uppercase tracking-wide text-neutral-500">
                  {columns.map((c) => (
                    <th key={c.key} className="px-3 py-2 font-medium">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredSessions.slice(0, 200).map((s, i) => (
                  <tr key={i} className="border-t border-[#1e1e1e]">
                    {columns.map((c) => (
                      <td key={c.key} className="max-w-xs truncate px-3 py-1.5 text-neutral-300" title={c.render(s)}>
                        {c.render(s)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredSessions.length === 0 && (
            <p className="py-3 text-sm text-neutral-500">No sessions in this range.</p>
          )}
          {filteredSessions.length > 200 && (
            <p className="mt-2 text-[11px] text-neutral-600">
              Preview shows the first 200 rows; export includes all {filteredSessions.length}.
            </p>
          )}
        </Card>
      )}
    </Page>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-300">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#4f9dff]"
      />
      <span className="truncate" title={label}>
        {label}
      </span>
    </label>
  );
}

function SummaryList({
  rows,
  max,
  color,
}: {
  rows: { name: string; secs: number; color?: string }[];
  max: number;
  color: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-neutral-500">No activity in this range.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r, i) => (
        <li key={i} className="flex items-center gap-3">
          <span className="w-40 shrink-0 truncate text-sm" title={r.name}>
            {r.name}
          </span>
          <div className="relative h-5 flex-1 overflow-hidden rounded bg-[#1a1a1a]">
            <div
              className="h-full rounded"
              style={{ width: `${Math.min(100, (r.secs / max) * 100)}%`, background: r.color || color, opacity: 0.85 }}
            />
          </div>
          <span className="w-20 shrink-0 text-right text-sm tabular-nums text-neutral-300">
            {formatDuration(r.secs)}
          </span>
        </li>
      ))}
    </ul>
  );
}
