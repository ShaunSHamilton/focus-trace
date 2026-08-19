import { groupClockOption } from "../../lib/echarts";
import { formatDuration } from "../../lib/format";
import type { GroupClock } from "../../lib/types";
import { ChartEmpty, EChart } from "./echart";

export function GroupClockChart({
  clock,
  hidden,
  height,
}: {
  clock: GroupClock;
  hidden?: Set<number>;
  height?: number;
}) {
  if (clock.cells.length === 0)
    return <ChartEmpty message="No focus activity in range" height={height ?? 240} />;

  // One row per day, plus room for the axis labels.
  const rows = Math.max(1, clock.days.length);
  const auto = Math.min(560, Math.max(160, rows * 26 + 56));

  return <EChart height={height ?? auto} option={groupClockOption({ clock, hidden, formatDuration })} />;
}
