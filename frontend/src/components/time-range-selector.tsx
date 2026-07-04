import { useEffect, useRef, useState } from "react";
import { CALENDAR_RANGES, RANGES, resolveRangeBounds, type CustomRange, type RangeKey } from "../lib/range";

function toLocalInputValue(unixSecs: number): string {
  const d = new Date(unixSecs * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInputValue(v: string): number | null {
  const ms = new Date(v).getTime();
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

function formatCustomLabel(c: CustomRange): string {
  const fmt = (s: number) =>
    new Date(s * 1000).toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return `${fmt(c.from)} → ${fmt(c.to)}`;
}

const btnClass = (active: boolean) =>
  `rounded-md px-2.5 py-1 whitespace-nowrap transition ${
    active ? "bg-[#262626] text-neutral-100" : "text-neutral-500 hover:text-neutral-300"
  }`;

export function TimeRangeSelector({
  value,
  custom,
  onChange,
}: {
  value: RangeKey;
  custom?: CustomRange;
  onChange: (key: RangeKey, custom?: CustomRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const openCustom = () => {
    const bounds = custom ?? resolveRangeBounds(value, custom);
    setDraftFrom(toLocalInputValue(bounds.from));
    setDraftTo(toLocalInputValue(bounds.to));
    setOpen((o) => !o);
  };

  const apply = () => {
    const from = fromLocalInputValue(draftFrom);
    const to = fromLocalInputValue(draftTo);
    if (from == null || to == null || from >= to) return;
    onChange("custom", { from, to });
    setOpen(false);
  };

  return (
    <div className="relative inline-flex items-center gap-1.5">
      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#262626] bg-[#0f0f0f] p-0.5 text-xs">
        {RANGES.map((r) => (
          <button key={r.key} onClick={() => onChange(r.key)} className={btnClass(value === r.key)}>
            {r.label}
          </button>
        ))}
        <span className="mx-0.5 h-4 w-px bg-[#262626]" />
        {CALENDAR_RANGES.map((r) => (
          <button key={r.key} onClick={() => onChange(r.key)} className={btnClass(value === r.key)}>
            {r.label}
          </button>
        ))}
        <span className="mx-0.5 h-4 w-px bg-[#262626]" />
        <button onClick={openCustom} className={btnClass(value === "custom")}>
          {value === "custom" && custom ? formatCustomLabel(custom) : "Custom…"}
        </button>
      </div>

      {open && (
        <div
          ref={popRef}
          className="absolute right-0 top-full z-20 mt-1.5 w-64 rounded-lg border border-[#2a2a2a] bg-[#141414] p-3 text-xs shadow-xl"
        >
          <label className="flex flex-col gap-1">
            <span className="text-neutral-500">From</span>
            <input
              type="datetime-local"
              value={draftFrom}
              onChange={(e) => setDraftFrom(e.target.value)}
              className="rounded-md border border-[#2a2a2a] bg-[#0f0f0f] px-2 py-1 text-neutral-200 outline-none focus:border-[#3b82f6]"
            />
          </label>
          <label className="mt-2 flex flex-col gap-1">
            <span className="text-neutral-500">To</span>
            <input
              type="datetime-local"
              value={draftTo}
              onChange={(e) => setDraftTo(e.target.value)}
              className="rounded-md border border-[#2a2a2a] bg-[#0f0f0f] px-2 py-1 text-neutral-200 outline-none focus:border-[#3b82f6]"
            />
          </label>
          <div className="mt-3 flex justify-end gap-2">
            <button
              onClick={() => setOpen(false)}
              className="rounded-md border border-[#2a2a2a] px-2.5 py-1 text-neutral-400 hover:text-neutral-200"
            >
              Cancel
            </button>
            <button onClick={apply} className="rounded-md bg-[#2563eb] px-2.5 py-1 font-medium text-white">
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
