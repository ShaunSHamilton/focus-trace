// TS mirrors of the Rust DTOs (serde camelCase). See backend/src/dto.rs.

/** Background init progress (backend/src/startup.rs). */
export interface StartupStatus {
  stage: string;
  ready: boolean;
  error: string | null;
}

export interface AppSnapshot {
  appId: number;
  name: string;
  exePath: string;
  isSystem: boolean;
  cpuPct: number;
  memBytes: number;
  diskReadB: number;
  diskWriteB: number;
  runSecs: number;
  isFocused: boolean;
}

export interface NetSnapshot {
  wifiInB: number;
  wifiOutB: number;
  ethInB: number;
  ethOutB: number;
  otherInB: number;
  otherOutB: number;
}

export interface LiveSnapshot {
  ts: number;
  apps: AppSnapshot[];
  net: NetSnapshot;
  focusedAppId: number | null;
  focusedTitle: string | null;
}

export interface AppAggregate {
  appId: number;
  name: string;
  exePath: string;
  isSystem: boolean;
  lastSeen: number;
  totalFocusSecs: number;
  totalRunSecs: number;
  avgCpuPct: number;
  avgMemBytes: number;
}

export interface MetricPoint {
  ts: number;
  cpuPct: number;
  memBytes: number;
  diskReadB: number;
  diskWriteB: number;
}

export interface NetPoint {
  ts: number;
  wifiInB: number;
  wifiOutB: number;
  ethInB: number;
  ethOutB: number;
  otherInB: number;
  otherOutB: number;
}

export interface NetTotals {
  wifiInB: number;
  wifiOutB: number;
  ethInB: number;
  ethOutB: number;
  otherInB: number;
  otherOutB: number;
}

export interface FocusSummaryRow {
  appId: number;
  name: string;
  focusSecs: number;
}

export interface TitleFocusRow {
  title: string;
  focusSecs: number;
}

export interface BrowserProfileRow {
  profile: string;
  focusSecs: number;
}

export interface UrlRow {
  url: string;
  focusSecs: number;
}

export interface WindowFocusRow {
  appId: number;
  name: string;
  title: string;
  focusSecs: number;
  color: string;
}

export type FocusDimension = "title" | "url" | "domain" | "exe" | "profile";

export interface FocusBreakdownRow {
  label: string;
  sublabel: string | null;
  focusSecs: number;
  color: string;
}

export interface FocusTimelineSeries {
  id: number; // title id; 0 = "(no title)", -1 = "Other". In group mode: group id.
  appName: string;
  title: string;
  totalSecs: number;
  color: string; // explicit color (group mode); empty = pick by index
}

// ── Focus groups ────────────────────────────────────────────────────────────

export type GroupField = "exe" | "title" | "browser_profile" | "url";
export type GroupOp = "contains" | "equals" | "regex";

export interface FocusGroupRule {
  field: GroupField;
  op: GroupOp;
  value: string;
}

export interface FocusGroup {
  id: number;
  name: string;
  color: string;
  rules: FocusGroupRule[];
}

/** Group payload sent on save (server assigns id/order). */
export interface FocusGroupInput {
  name: string;
  color: string;
  rules: FocusGroupRule[];
}

export interface FocusGroupSummaryRow {
  groupId: number; // 0 = "Ungrouped"
  name: string;
  color: string;
  focusSecs: number;
}

/** One (local day, time-of-day slot, group) cell of the group clock heatmap. */
export interface GroupClockCell {
  day: number; // local-midnight day key (unix secs, shifted to local; format as UTC)
  slot: number; // slot index within the day
  groupId: number;
  secs: number;
}

/** Focus time per group, bucketed by local day x time-of-day slot. */
export interface GroupClock {
  slotSecs: number;
  days: number[];
  groups: FocusGroupSummaryRow[];
  cells: GroupClockCell[];
}

/** Known executables + titles + browser profiles + URLs for autocompleting group rule values. */
export interface FocusFilterOptions {
  exes: string[];
  titles: string[];
  browserProfiles: string[];
  urls: string[];
}

export interface FocusTimelinePoint {
  ts: number;
  secs: number[]; // aligned to FocusTimeline.series order
}

export interface FocusTimeline {
  bucketSecs: number;
  series: FocusTimelineSeries[];
  points: FocusTimelinePoint[];
}

export interface DayFocus {
  day: number; // unix secs at UTC midnight
  focusSecs: number;
}

export interface Panel {
  id: number;
  dashboardId: number;
  title: string;
  kind: string;
  chartType: string;
  argsJson: string;
  rangeKey: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sort: number;
}

export interface Dashboard {
  id: number;
  name: string;
  isDefault: boolean;
  sort: number;
  panels: Panel[];
}

/** Panel payload sent on save (server assigns id/dashboardId). */
export interface PanelInput {
  title: string;
  kind: string;
  chartType: string;
  argsJson: string;
  rangeKey: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sort: number;
}

export interface TrackingConfig {
  ignoreSystemProcesses: boolean;
  pollSecs: number;
  rawRetentionDays: number;
  ignoreExes: string[];
  forceTrackExes: string[];
}

/** One individual focus session for the downloadable activity report. */
export interface SessionDetailRow {
  startedAt: number;
  endedAt: number;
  duration: number;
  appName: string;
  exePath: string;
  title: string;
  url: string | null;
  browserProfile: string | null;
  groupName: string;
  groupColor: string;
}

/** User-configured generic LLM endpoint used to summarize a report. */
export interface ReportLlmConfig {
  url: string;
  extraHeaders: string; // newline-delimited "Name: Value" lines
  bodyTemplate: string; // raw JSON body with {{content}} / {{prompt}} placeholders
  responsePath: string; // JSON pointer to the summary text; empty = raw body
}

// ── Database browser ────────────────────────────────────────────────────────

/** A SQLite cell. Blobs are not transferred; only their byte length. */
export type DbValue = null | number | string | { blob: number };

export interface DbInfo {
  path: string;
  sizeBytes: number;
  walBytes: number;
  sqliteVersion: string;
}

export interface DbTable {
  name: string;
  kind: "table" | "view";
  withoutRowid: boolean;
  rowCount: number | null;
  sql: string | null;
}

export interface DbColumn {
  cid: number;
  name: string;
  declType: string;
  notNull: boolean;
  defaultValue: string | null;
  /** 1-based PRIMARY KEY position; 0 = not in key. */
  pk: number;
}

export interface DbIndex {
  name: string;
  unique: boolean;
  origin: "c" | "u" | "pk";
  columns: string[];
  sql: string | null;
}

export interface DbTableSchema {
  name: string;
  kind: "table" | "view";
  withoutRowid: boolean;
  sql: string | null;
  keyColumns: string[];
  columns: DbColumn[];
  indexes: DbIndex[];
}

export interface DbRow {
  key: DbValue[];
  values: DbValue[];
}

export interface DbRowsPage {
  columns: string[];
  columnTypes: string[];
  keyColumns: string[];
  editable: boolean;
  rows: DbRow[];
  total: number;
}

export interface DbQueryResult {
  columns: string[];
  rows: DbValue[][];
  rowsAffected: number;
  statements: number;
  truncated: boolean;
  elapsedMs: number;
}
