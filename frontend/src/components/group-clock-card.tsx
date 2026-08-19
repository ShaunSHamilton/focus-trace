import { memo, useState } from "react";
import { useCommand } from "../hooks/use-command";
import { formatDuration } from "../lib/format";
import { focusGroupClock } from "../lib/ipc";
import { Card } from "./card";
import { GroupClockChart } from "./charts/group-clock-chart";

const SLOTS: { secs: number; label: string }[] = [
  { secs: 900, label: "15m" },
  { secs: 1800, label: "30m" },
  { secs: 3600, label: "1h" },
];

/**
 * "What was I in at 10am?" — a day x time-of-day heatmap where each cell takes
 * the color of the group that held focus longest in that slot.
 */
export const GroupClockCard = memo(function GroupClockCard({
  from,
  to,
  className,
}: {
  from: number;
  to: number;
  className?: string;
}) {
  const [slotSecs, setSlotSecs] = useState(1800);
  const [hidden, setHidden] = useState<Set<number>>(new Set());

  const { data, loading, error } = useCommand(
    () => focusGroupClock(from, to, slotSecs),
    [from, to, slotSecs],
    { live: true },
  );

  const toggle = (id: number) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const groups = data?.groups ?? [];

  return (
    <Card
      title="Group in focus, by time of day"
      className={className}
      action={
        <div className="inline-flex rounded-lg border border-[#262626] bg-[#0f0f0f] p-0.5 text-xs">
          {SLOTS.map((s) => (
            <button
              key={s.secs}
              onClick={() => setSlotSecs(s.secs)}
              className={`rounded-md px-2 py-1 transition ${
                slotSecs === s.secs
                  ? "bg-[#262626] text-neutral-100"
                  : "text-neutral-500 hover:text-neutral-300"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      }
    >
      {error && <p className="text-sm text-red-400">{error}</p>}
      {loading && !data && <p className="text-sm text-neutral-500">Loading…</p>}

      {data && (
        <>
          <GroupClockChart clock={data} hidden={hidden} />
          {groups.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {groups.map((g) => {
                const off = hidden.has(g.groupId);
                return (
                  <button
                    key={g.groupId}
                    onClick={() => toggle(g.groupId)}
                    className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition ${
                      off
                        ? "border-[#222] text-neutral-600"
                        : "border-[#333] text-neutral-300 hover:bg-[#1c1c1c]"
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: g.color || "#525252", opacity: off ? 0.3 : 1 }}
                    />
                    <span className="max-w-[180px] truncate">{g.name}</span>
                    <span className="text-neutral-500">{formatDuration(g.focusSecs)}</span>
                  </button>
                );
              })}
            </div>
          )}
          <p className="mt-3 text-[11px] text-neutral-600">
            Each cell shows the group with the most focus in that{" "}
            {SLOTS.find((s) => s.secs === slotSecs)?.label ?? ""} of the day; fainter cells were
            mostly idle. Click a group to hide it.
          </p>
        </>
      )}
    </Card>
  );
});
