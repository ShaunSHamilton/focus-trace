// Typed wrappers over Tauri IPC commands. Tauri converts camelCase JS args to
// the Rust commands' snake_case parameters automatically.

import { invoke } from "@tauri-apps/api/core";
import type {
  AppAggregate,
  BrowserProfileRow,
  Dashboard,
  DayFocus,
  DbInfo,
  DbQueryResult,
  DbRowsPage,
  DbTable,
  DbTableSchema,
  DbValue,
  FocusBreakdownRow,
  FocusDimension,
  FocusFilterOptions,
  FocusGroup,
  FocusGroupInput,
  FocusGroupSummaryRow,
  FocusSummaryRow,
  FocusTimeline,
  GroupClock,
  LiveSnapshot,
  MetricPoint,
  NetPoint,
  NetTotals,
  PanelInput,
  ReportLlmConfig,
  SessionDetailRow,
  StartupStatus,
  TitleFocusRow,
  TrackingConfig,
  UrlRow,
  WindowFocusRow,
} from "./types";

export const startupStatus = () => invoke<StartupStatus>("startup_status");

export const restartApp = () => invoke<void>("restart_app");

export const getUiState = () => invoke<string | null>("get_ui_state");

export const setUiState = (json: string) => invoke<void>("set_ui_state", { json });

export const liveSnapshot = () => invoke<LiveSnapshot | null>("live_snapshot");

export const listApps = (windowSecs?: number) =>
  invoke<AppAggregate[]>("list_apps", { windowSecs });

export const appHistory = (
  appId: number,
  from: number,
  to: number,
  bucketSecs?: number,
) => invoke<MetricPoint[]>("app_history", { appId, from, to, bucketSecs });

export const networkHistory = (from: number, to: number, bucketSecs?: number) =>
  invoke<NetPoint[]>("network_history", { from, to, bucketSecs });

export const networkTotals = (from: number, to: number) =>
  invoke<NetTotals>("network_totals", { from, to });

export const focusSummary = (from: number, to: number, limit?: number) =>
  invoke<FocusSummaryRow[]>("focus_summary", { from, to, limit });

export const appWindowFocus = (
  appId: number,
  from: number,
  to: number,
  limit?: number,
) => invoke<TitleFocusRow[]>("app_window_focus", { appId, from, to, limit });

export const windowFocusSummary = (from: number, to: number, limit?: number) =>
  invoke<WindowFocusRow[]>("window_focus_summary", { from, to, limit });

export const focusBreakdown = (
  dimension: FocusDimension,
  from: number,
  to: number,
  limit?: number,
) => invoke<FocusBreakdownRow[]>("focus_breakdown", { dimension, from, to, limit });

export const appBrowserProfileFocus = (
  appId: number,
  from: number,
  to: number,
  limit?: number,
) => invoke<BrowserProfileRow[]>("app_browser_profile_focus", { appId, from, to, limit });

export const appUrlFocus = (
  appId: number,
  from: number,
  to: number,
  limit?: number,
) => invoke<UrlRow[]>("app_url_focus", { appId, from, to, limit });

export const focusTimeline = (
  from: number,
  to: number,
  bucketSecs?: number,
  limit?: number,
) => invoke<FocusTimeline>("focus_timeline", { from, to, bucketSecs, limit });

export const focusByDay = (from: number, to: number) =>
  invoke<DayFocus[]>("focus_by_day", { from, to });

// ── Activity report ─────────────────────────────────────────────────────────

export const focusSessionsDetail = (from: number, to: number, limit?: number) =>
  invoke<SessionDetailRow[]>("focus_sessions_detail", { from, to, limit });

export const saveTextFile = (path: string, contents: string) =>
  invoke<void>("save_text_file", { path, contents });

export const getReportLlmConfig = () =>
  invoke<ReportLlmConfig>("get_report_llm_config");

export const setReportLlmConfig = (config: ReportLlmConfig) =>
  invoke<void>("set_report_llm_config", { config });

export const summarizeReport = (reportText: string, prompt?: string) =>
  invoke<string>("summarize_report", { reportText, prompt });

// ── Focus groups ────────────────────────────────────────────────────────────

export const listFocusGroups = () => invoke<FocusGroup[]>("list_focus_groups");

export const saveFocusGroups = (groups: FocusGroupInput[]) =>
  invoke<void>("save_focus_groups", { groups });

export const focusFilterOptions = () =>
  invoke<FocusFilterOptions>("focus_filter_options");

export const focusByGroup = (from: number, to: number) =>
  invoke<FocusGroupSummaryRow[]>("focus_by_group", { from, to });

/** Local-clock heatmap data: which group held focus at each time of day. */
export const focusGroupClock = (
  from: number,
  to: number,
  slotSecs?: number,
  tzOffsetMins: number = -new Date().getTimezoneOffset(),
) => invoke<GroupClock>("focus_group_clock", { from, to, slotSecs, tzOffsetMins });

export const focusGroupTimeline = (
  from: number,
  to: number,
  bucketSecs?: number,
) => invoke<FocusTimeline>("focus_group_timeline", { from, to, bucketSecs });

// ── Custom dashboards ─────────────────────────────────────────────────────────

export const listDashboards = () => invoke<Dashboard[]>("list_dashboards");

export const createDashboard = (name: string) =>
  invoke<number>("create_dashboard", { name });

export const renameDashboard = (id: number, name: string) =>
  invoke<void>("rename_dashboard", { id, name });

export const deleteDashboard = (id: number) =>
  invoke<void>("delete_dashboard", { id });

export const savePanels = (dashboardId: number, panels: PanelInput[]) =>
  invoke<void>("save_panels", { dashboardId, panels });

export const getTrackingConfig = () =>
  invoke<TrackingConfig>("get_tracking_config");

export const setTrackingConfig = (config: TrackingConfig) =>
  invoke<void>("set_tracking_config", { config });

export const getStartOnBoot = () => invoke<boolean>("get_start_on_boot");

export const setStartOnBoot = (enabled: boolean) =>
  invoke<void>("set_start_on_boot", { enabled });

// ── Database browser ──────────────────────────────────────────────────────────

export const dbInfo = () => invoke<DbInfo>("db_info");

export const dbTables = () => invoke<DbTable[]>("db_tables");

export const dbTableSchema = (table: string) =>
  invoke<DbTableSchema>("db_table_schema", { table });

export const dbTableRows = (args: {
  table: string;
  offset: number;
  limit: number;
  orderBy?: string;
  desc?: boolean;
  whereClause?: string;
}) => invoke<DbRowsPage>("db_table_rows", args);

export const dbUpdateCell = (table: string, key: DbValue[], column: string, value: DbValue) =>
  invoke<number>("db_update_cell", { table, key, column, value });

export const dbInsertRow = (table: string, values: Record<string, DbValue>) =>
  invoke<number>("db_insert_row", { table, values });

export const dbDeleteRows = (table: string, keys: DbValue[][]) =>
  invoke<number>("db_delete_rows", { table, keys });

export const dbSqlIsReadonly = (sql: string) => invoke<boolean>("db_sql_is_readonly", { sql });

export const dbExecute = (sql: string) => invoke<DbQueryResult>("db_execute", { sql });
