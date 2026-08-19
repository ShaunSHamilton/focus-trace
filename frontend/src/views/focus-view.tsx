import { useState } from "react";
import { Card } from "../components/card";
import { GroupClockCard } from "../components/group-clock-card";
import { Page } from "../components/page";
import { TimeRangeSelector } from "../components/time-range-selector";
import { useCommand } from "../hooks/use-command";
import { COLORS } from "../lib/colors";
import { formatDuration } from "../lib/format";
import { appWindowFocus, focusBreakdown, focusByGroup, focusSummary } from "../lib/ipc";
import { resolveRangeBounds, type CustomRange, type RangeKey } from "../lib/range";
import { useUiState } from "../lib/ui-state";
import type { FocusDimension, FocusSummaryRow } from "../lib/types";

type GroupBy = "app" | "group";

const DIMENSIONS: { value: FocusDimension; label: string; card: string; empty: string }[] = [
  { value: "title", label: "Title", card: "Top window titles", empty: "No window titles recorded in this range." },
  { value: "url", label: "URL", card: "Top URLs", empty: "No URLs recorded in this range." },
  { value: "domain", label: "Domain", card: "Top domains", empty: "No domains recorded in this range." },
  { value: "exe", label: "Executable", card: "Top executables", empty: "No focus activity in this range." },
  { value: "profile", label: "Profile", card: "Top browser profiles", empty: "No browser profiles recorded in this range." },
];

export function FocusView() {
  const { state, setFocus } = useUiState();
  const { rangeKey, custom, groupBy, dim } = state.focus;
  const bounds = resolveRangeBounds(rangeKey, custom);
  const dimMeta = DIMENSIONS.find((d) => d.value === dim)!;

  const selectRange = (k: RangeKey, c?: CustomRange) => setFocus({ rangeKey: k, custom: c });
  const setGroupBy = (v: GroupBy) => setFocus({ groupBy: v });
  const setDim = (v: FocusDimension) => setFocus({ dim: v });

  const { data: apps, loading } = useCommand(
    () => {
      const { from, to } = bounds;
      return focusSummary(from, to, 30);
    },
    [rangeKey, custom],
    { live: true },
  );

  const { data: groups, loading: groupsLoading } = useCommand(
    () => {
      const { from, to } = bounds;
      return focusByGroup(from, to);
    },
    [rangeKey, custom],
    { live: true },
  );

  const { data: breakdown, loading: breakdownLoading } = useCommand(
    () => {
      const { from, to } = bounds;
      return focusBreakdown(dim, from, to, 25);
    },
    [rangeKey, custom, dim],
    { live: true },
  );

  const appRows = apps ?? [];
  const appMax = Math.max(1, ...appRows.map((r) => r.focusSecs));
  const groupRows = groups ?? [];
  const groupMax = Math.max(1, ...groupRows.map((r) => r.focusSecs));
  const breakdownRows = breakdown ?? [];
  const breakdownMax = Math.max(1, ...breakdownRows.map((r) => r.focusSecs));

  return (
    <Page
      title="Focus time"
      action={
        <div className="flex items-center gap-2">
          <Toggle value={groupBy} onChange={setGroupBy} />
          <TimeRangeSelector value={rangeKey} custom={custom} onChange={selectRange} />
        </div>
      }
    >
      {groupBy === "group" ? (
        <Card title="Time in foreground, by group">
          {groupsLoading && !groups && <p className="text-sm text-neutral-500">Loading…</p>}
          {!groupsLoading && groupRows.length === 0 && (
            <p className="text-sm text-neutral-500">No focus activity in this range.</p>
          )}
          <ul className="flex flex-col gap-2">
            {groupRows.map((r) => (
              <li key={r.groupId} className="flex items-center gap-3">
                <span className="w-40 shrink-0 truncate text-sm" title={r.name}>
                  {r.name}
                </span>
                <Bar fraction={r.focusSecs / groupMax} color={r.color || COLORS.accent} />
                <span className="w-20 shrink-0 text-right text-sm tabular-nums text-neutral-300">
                  {formatDuration(r.focusSecs)}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-neutral-600">
            Define groups and rules in the Groups view. Unmatched activity is “Ungrouped”.
          </p>
        </Card>
      ) : (
        <Card title="Time in foreground, by app">
          {loading && !apps && <p className="text-sm text-neutral-500">Loading…</p>}
          {!loading && appRows.length === 0 && (
            <p className="text-sm text-neutral-500">No focus activity in this range.</p>
          )}
          <ul className="flex flex-col gap-2">
            {appRows.map((r) => (
              <AppFocusRow key={r.appId} row={r} max={appMax} from={bounds.from} to={bounds.to} />
            ))}
          </ul>
          {appRows.length > 0 && (
            <p className="mt-3 text-[11px] text-neutral-600">
              Expand an app to see its window titles.
            </p>
          )}
        </Card>
      )}

      <GroupClockCard from={bounds.from} to={bounds.to} className="mt-4" />

      <Card
        title={dimMeta.card}
        className="mt-4"
        action={<DimensionToggle value={dim} onChange={setDim} />}
      >
        {breakdownLoading && !breakdown && (
          <p className="text-sm text-neutral-500">Loading…</p>
        )}
        {!breakdownLoading && breakdownRows.length === 0 && (
          <p className="text-sm text-neutral-500">{dimMeta.empty}</p>
        )}
        <ul className="flex flex-col gap-2">
          {breakdownRows.map((r, i) => (
            <li key={i} className="flex items-center gap-3">
              <div
                className="w-56 shrink-0"
                title={r.sublabel ? `${r.sublabel} — ${r.label}` : r.label}
              >
                <span className="block truncate text-sm text-neutral-200">{r.label}</span>
                {r.sublabel && (
                  <span className="block truncate text-[11px] text-neutral-500">
                    {r.sublabel}
                  </span>
                )}
              </div>
              <Bar fraction={r.focusSecs / breakdownMax} color={r.color || COLORS.accent} />
              <span className="w-20 shrink-0 text-right text-sm tabular-nums text-neutral-300">
                {formatDuration(r.focusSecs)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}

function AppFocusRow({
  row,
  max,
  from,
  to,
}: {
  row: FocusSummaryRow;
  max: number;
  from: number;
  to: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 text-left"
      >
        <span className="w-3 text-xs text-neutral-500">{open ? "▾" : "▸"}</span>
        <span className="w-40 shrink-0 truncate text-sm" title={row.name}>
          {row.name}
        </span>
        <Bar fraction={row.focusSecs / max} color={COLORS.accent} />
        <span className="w-20 shrink-0 text-right text-sm tabular-nums text-neutral-300">
          {formatDuration(row.focusSecs)}
        </span>
      </button>
      {open && <TitleBreakdown appId={row.appId} from={from} to={to} />}
    </li>
  );
}

function TitleBreakdown({ appId, from, to }: { appId: number; from: number; to: number }) {
  const { data, loading } = useCommand(
    () => appWindowFocus(appId, from, to, 10),
    [appId, from, to],
    { live: true },
  );

  const rows = data ?? [];
  const max = Math.max(1, ...rows.map((r) => r.focusSecs));

  return (
    <ul className="mb-2 ml-6 mt-1 flex flex-col gap-1 border-l border-[#262626] pl-3">
      {loading && !data && <li className="text-xs text-neutral-500">Loading…</li>}
      {!loading && rows.length === 0 && (
        <li className="text-xs text-neutral-600">No window titles recorded.</li>
      )}
      {rows.map((t, i) => (
        <li key={i} className="flex items-center gap-2">
          <span className="w-48 shrink-0 truncate text-xs text-neutral-400" title={t.title}>
            {t.title}
          </span>
          <div className="relative h-3 flex-1 overflow-hidden rounded bg-[#1a1a1a]">
            <div
              className="h-full rounded"
              style={{ width: `${(t.focusSecs / max) * 100}%`, background: COLORS.mem, opacity: 0.7 }}
            />
          </div>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-neutral-400">
            {formatDuration(t.focusSecs)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Toggle({ value, onChange }: { value: GroupBy; onChange: (v: GroupBy) => void }) {
  const opts: { value: GroupBy; label: string }[] = [
    { value: "app", label: "By app" },
    { value: "group", label: "By group" },
  ];
  return (
    <div className="inline-flex rounded-lg border border-[#262626] bg-[#0f0f0f] p-0.5 text-xs">
      {opts.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2 py-1 transition ${
            value === o.value
              ? "bg-[#262626] text-neutral-100"
              : "text-neutral-500 hover:text-neutral-300"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function DimensionToggle({
  value,
  onChange,
}: {
  value: FocusDimension;
  onChange: (v: FocusDimension) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-[#262626] bg-[#0f0f0f] p-0.5 text-xs">
      {DIMENSIONS.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2 py-1 transition ${
            value === o.value
              ? "bg-[#262626] text-neutral-100"
              : "text-neutral-500 hover:text-neutral-300"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Bar({ fraction, color }: { fraction: number; color: string }) {
  return (
    <div className="relative h-6 flex-1 overflow-hidden rounded bg-[#1a1a1a]">
      <div
        className="h-full rounded"
        style={{ width: `${Math.min(100, fraction * 100)}%`, background: color, opacity: 0.85 }}
      />
    </div>
  );
}
