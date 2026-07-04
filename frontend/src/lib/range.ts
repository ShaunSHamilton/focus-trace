export type RangeKey = "1h" | "24h" | "7d" | "30d" | "today" | "yesterday" | "week" | "custom";

export interface Range {
  key: RangeKey;
  label: string;
  secs: number;
  bucket: number; // server-side downsample bucket (seconds)
}

export const RANGES: Range[] = [
  { key: "1h", label: "1H", secs: 3600, bucket: 5 },
  { key: "24h", label: "24H", secs: 86_400, bucket: 300 },
  { key: "7d", label: "7D", secs: 604_800, bucket: 3600 },
  { key: "30d", label: "30D", secs: 2_592_000, bucket: 21_600 },
];

/** Calendar-aligned presets (local time), distinct from the rolling-duration RANGES above. */
export const CALENDAR_RANGES: { key: RangeKey; label: string; bucket: number }[] = [
  { key: "today", label: "Today", bucket: 300 },
  { key: "yesterday", label: "Yesterday", bucket: 300 },
  { key: "week", label: "This week", bucket: 3600 },
];

export interface CustomRange {
  from: number; // unix secs
  to: number; // unix secs
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function startOfWeek(d: Date): Date {
  const out = startOfDay(d);
  const day = out.getDay(); // 0 = Sunday
  const diff = day === 0 ? 6 : day - 1; // week starts Monday
  out.setDate(out.getDate() - diff);
  return out;
}

/** Resolve any RangeKey (rolling, calendar, or custom) to concrete unix-second bounds. */
export function resolveRangeBounds(key: RangeKey, custom?: CustomRange): { from: number; to: number } {
  const now = new Date();
  switch (key) {
    case "today": {
      return { from: Math.floor(startOfDay(now).getTime() / 1000), to: Math.floor(now.getTime() / 1000) };
    }
    case "yesterday": {
      const start = startOfDay(now);
      start.setDate(start.getDate() - 1);
      const end = startOfDay(now);
      return { from: Math.floor(start.getTime() / 1000), to: Math.floor(end.getTime() / 1000) };
    }
    case "week": {
      return { from: Math.floor(startOfWeek(now).getTime() / 1000), to: Math.floor(now.getTime() / 1000) };
    }
    case "custom": {
      if (custom) return custom;
      // Fall through to a sane default if custom bounds are missing.
      return rangeBounds(RANGES[1].secs);
    }
    default: {
      const r = RANGES.find((r) => r.key === key) ?? RANGES[1];
      return rangeBounds(r.secs);
    }
  }
}

/** Downsample bucket size (secs) for a resolved range — used by history/timeline queries. */
export function bucketFor(key: RangeKey, custom?: CustomRange): number {
  const rolling = RANGES.find((r) => r.key === key);
  if (rolling) return rolling.bucket;
  const cal = CALENDAR_RANGES.find((r) => r.key === key);
  if (cal) return cal.bucket;
  if (key === "custom" && custom) {
    const span = custom.to - custom.from;
    if (span <= 3600) return 5;
    if (span <= 86_400) return 300;
    if (span <= 604_800) return 3600;
    return 21_600;
  }
  return RANGES[1].bucket;
}

export function rangeBounds(secs: number): { from: number; to: number } {
  const to = Math.floor(Date.now() / 1000);
  return { from: to - secs, to };
}

export type FocusRangeKey = "1h" | "2h" | "6h" | "12h" | "1d" | "2d" | "7d" | "30d";

export interface FocusRange {
  key: FocusRangeKey;
  label: string;
  secs: number;
  bucket: number; // ~60-120 points per range
}

export const FOCUS_RANGES: FocusRange[] = [
  { key: "1h", label: "1h", secs: 3600, bucket: 60 },
  { key: "2h", label: "2h", secs: 7200, bucket: 120 },
  { key: "6h", label: "6h", secs: 21_600, bucket: 300 },
  { key: "12h", label: "12h", secs: 43_200, bucket: 600 },
  { key: "1d", label: "1d", secs: 86_400, bucket: 1200 },
  { key: "2d", label: "2d", secs: 172_800, bucket: 2400 },
  { key: "7d", label: "7d", secs: 604_800, bucket: 7200 },
  { key: "30d", label: "30d", secs: 2_592_000, bucket: 21_600 },
];
