use tauri::{AppHandle, State, Window};

use crate::db::{browser, queries};
use crate::dto::{
    AppAggregate, BrowserProfileRow, Dashboard, DayFocus, DbInfo, DbQueryResult, DbRowsPage,
    DbTable, DbTableSchema, FocusBreakdownRow, FocusFilterOptions,
    FocusGroup, FocusGroupInput, FocusGroupSummaryRow, FocusSummaryRow, FocusTimeline, GroupClock,
    LiveSnapshot, MetricPoint, NetPoint, NetTotals, PanelInput, SessionDetailRow, TitleFocusRow, UrlRow,
    WindowFocusRow,
};
use crate::error::Error;
use crate::focus_groups::Matcher;
use crate::report_llm::{self, ReportLlmConfig};
use crate::settings::TrackingConfig;
use crate::startup::{Startup, StartupStatus};
use crate::state::AppState;
use crate::util;

/// Background init progress; safe to call before `AppState` exists.
#[tauri::command]
pub fn startup_status(startup: State<'_, Startup>) -> StartupStatus {
    startup.get()
}

#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.restart()
}

#[tauri::command]
pub fn hide_window(window: Window) {
    let _ = window.hide();
}

/// Most recent telemetry tick (cached by the poll loop); `None` before tick #1.
#[tauri::command]
pub fn live_snapshot(state: State<'_, AppState>) -> Result<Option<LiveSnapshot>, Error> {
    Ok(state.last_snapshot.lock().unwrap().clone())
}

/// Tracked apps with lifetime totals + average CPU/mem over the last
/// `window_secs` seconds (defaults to all time).
#[tauri::command]
pub fn list_apps(
    state: State<'_, AppState>,
    window_secs: Option<i64>,
) -> Result<Vec<AppAggregate>, Error> {
    let since = window_secs.map(|w| util::now_unix() - w).unwrap_or(0);
    let conn = state.db.lock().unwrap();
    queries::list_apps(&conn, since)
}

#[tauri::command]
pub fn app_history(
    state: State<'_, AppState>,
    app_id: i64,
    from: i64,
    to: i64,
    bucket_secs: Option<i64>,
) -> Result<Vec<MetricPoint>, Error> {
    let conn = state.db.lock().unwrap();
    queries::app_history(&conn, app_id, from, to, bucket_secs.unwrap_or(1))
}

#[tauri::command]
pub fn network_history(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    bucket_secs: Option<i64>,
) -> Result<Vec<NetPoint>, Error> {
    let conn = state.db.lock().unwrap();
    queries::network_history(&conn, from, to, bucket_secs.unwrap_or(1))
}

#[tauri::command]
pub fn network_totals(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
) -> Result<NetTotals, Error> {
    let conn = state.db.lock().unwrap();
    queries::network_totals(&conn, from, to)
}

#[tauri::command]
pub fn focus_summary(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<FocusSummaryRow>, Error> {
    let conn = state.db.lock().unwrap();
    queries::focus_summary(&conn, from, to, limit.unwrap_or(50))
}

/// Top window titles within one app (e.g. browser tabs) over a range.
#[tauri::command]
pub fn app_window_focus(
    state: State<'_, AppState>,
    app_id: i64,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<TitleFocusRow>, Error> {
    let conn = state.db.lock().unwrap();
    queries::app_window_focus(&conn, app_id, from, to, limit.unwrap_or(50))
}

/// Focus time per browser profile for one Chromium app (Chrome, Edge, Brave).
#[tauri::command]
pub fn app_browser_profile_focus(
    state: State<'_, AppState>,
    app_id: i64,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<BrowserProfileRow>, Error> {
    let conn = state.db.lock().unwrap();
    queries::app_browser_profile_focus(&conn, app_id, from, to, limit.unwrap_or(50))
}

/// Focus time per URL for one Chromium app over a range.
#[tauri::command]
pub fn app_url_focus(
    state: State<'_, AppState>,
    app_id: i64,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<UrlRow>, Error> {
    let conn = state.db.lock().unwrap();
    queries::app_url_focus(&conn, app_id, from, to, limit.unwrap_or(50))
}

/// Top window titles across all apps over a range.
#[tauri::command]
pub fn window_focus_summary(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<WindowFocusRow>, Error> {
    let conn = state.db.lock().unwrap();
    let matcher = Matcher::build(&queries::list_focus_groups(&conn)?);
    queries::window_focus_summary(&conn, &matcher, from, to, limit.unwrap_or(50))
}

/// Top focus rows across all apps grouped by `dimension`: "title", "url",
/// "domain" (URL host), "exe" (executable), or "profile" (browser profile).
#[tauri::command]
pub fn focus_breakdown(
    state: State<'_, AppState>,
    dimension: String,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<FocusBreakdownRow>, Error> {
    let conn = state.db.lock().unwrap();
    let matcher = Matcher::build(&queries::list_focus_groups(&conn)?);
    queries::focus_breakdown(&conn, &matcher, &dimension, from, to, limit.unwrap_or(50))
}

/// Per-window focus split across time buckets over a range (for the timeline chart).
#[tauri::command]
pub fn focus_timeline(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    bucket_secs: Option<i64>,
    limit: Option<i64>,
) -> Result<FocusTimeline, Error> {
    let conn = state.db.lock().unwrap();
    queries::focus_timeline(&conn, from, to, bucket_secs.unwrap_or(600), limit.unwrap_or(30))
}

/// Total focus seconds per UTC day over a range (calendar-heatmap panel).
#[tauri::command]
pub fn focus_by_day(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
) -> Result<Vec<DayFocus>, Error> {
    let conn = state.db.lock().unwrap();
    queries::focus_by_day(&conn, from, to)
}

/// Individual focus sessions over a range (newest first), each tagged with its
/// assigned group — backs the downloadable activity report.
#[tauri::command]
pub fn focus_sessions_detail(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    limit: Option<i64>,
) -> Result<Vec<SessionDetailRow>, Error> {
    let conn = state.db.lock().unwrap();
    let matcher = Matcher::build(&queries::list_focus_groups(&conn)?);
    queries::focus_sessions_detail(&conn, &matcher, from, to, limit.unwrap_or(5000))
}

// ── Focus groups ──────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_focus_groups(state: State<'_, AppState>) -> Result<Vec<FocusGroup>, Error> {
    let conn = state.db.lock().unwrap();
    queries::list_focus_groups(&conn)
}

#[tauri::command]
pub fn save_focus_groups(
    state: State<'_, AppState>,
    groups: Vec<FocusGroupInput>,
) -> Result<(), Error> {
    let mut conn = state.db.lock().unwrap();
    queries::replace_focus_groups(&mut conn, &groups)
}

/// Distinct executables + window titles for autocompleting group rule values.
#[tauri::command]
pub fn focus_filter_options(state: State<'_, AppState>) -> Result<FocusFilterOptions, Error> {
    let conn = state.db.lock().unwrap();
    queries::focus_filter_options(&conn)
}

/// Focus time per user-defined group over a range ("Ungrouped" catches the rest).
#[tauri::command]
pub fn focus_by_group(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
) -> Result<Vec<FocusGroupSummaryRow>, Error> {
    let conn = state.db.lock().unwrap();
    let matcher = Matcher::build(&queries::list_focus_groups(&conn)?);
    queries::focus_by_group(&conn, &matcher, from, to)
}

/// Per-group focus split across time buckets over a range (grouped timeline chart).
#[tauri::command]
pub fn focus_group_timeline(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    bucket_secs: Option<i64>,
) -> Result<FocusTimeline, Error> {
    let conn = state.db.lock().unwrap();
    let matcher = Matcher::build(&queries::list_focus_groups(&conn)?);
    queries::focus_group_timeline(&conn, &matcher, from, to, bucket_secs.unwrap_or(600))
}

/// Focus time per group by local day x time-of-day slot (group clock heatmap).
/// `tz_offset_mins` is minutes east of UTC, so bucketing follows the local clock.
#[tauri::command]
pub fn focus_group_clock(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    slot_secs: Option<i64>,
    tz_offset_mins: Option<i64>,
) -> Result<GroupClock, Error> {
    let conn = state.db.lock().unwrap();
    let matcher = Matcher::build(&queries::list_focus_groups(&conn)?);
    queries::focus_group_clock(
        &conn,
        &matcher,
        from,
        to,
        slot_secs.unwrap_or(1_800),
        tz_offset_mins.unwrap_or(0),
    )
}

// ── Custom dashboards ─────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_dashboards(state: State<'_, AppState>) -> Result<Vec<Dashboard>, Error> {
    let conn = state.db.lock().unwrap();
    queries::list_dashboards(&conn)
}

#[tauri::command]
pub fn create_dashboard(state: State<'_, AppState>, name: String) -> Result<i64, Error> {
    let conn = state.db.lock().unwrap();
    queries::create_dashboard(&conn, &name)
}

#[tauri::command]
pub fn rename_dashboard(state: State<'_, AppState>, id: i64, name: String) -> Result<(), Error> {
    let conn = state.db.lock().unwrap();
    queries::rename_dashboard(&conn, id, &name)
}

#[tauri::command]
pub fn delete_dashboard(state: State<'_, AppState>, id: i64) -> Result<(), Error> {
    let conn = state.db.lock().unwrap();
    queries::delete_dashboard(&conn, id)
}

/// Replace all panels of a dashboard (used to persist the editor's layout).
#[tauri::command]
pub fn save_panels(
    state: State<'_, AppState>,
    dashboard_id: i64,
    panels: Vec<PanelInput>,
) -> Result<(), Error> {
    let mut conn = state.db.lock().unwrap();
    queries::replace_panels(&mut conn, dashboard_id, &panels)
}

/// Write `contents` to `path` (an absolute path the user chose via the save
/// dialog). Kept in the backend so writes bypass the fs-plugin path scope.
#[tauri::command]
pub fn save_text_file(path: String, contents: String) -> Result<(), Error> {
    std::fs::write(&path, contents).map_err(|e| {
        Error::new(
            crate::error::ErrorKind::FS,
            format!("failed to write {path}: {e}"),
            "Could not save the file.",
        )
    })
}

// ── Report LLM endpoint ─────────────────────────────────────────────────────

#[tauri::command]
pub fn get_report_llm_config(state: State<'_, AppState>) -> Result<ReportLlmConfig, Error> {
    let conn = state.db.lock().unwrap();
    ReportLlmConfig::load(&conn)
}

#[tauri::command]
pub fn set_report_llm_config(
    state: State<'_, AppState>,
    config: ReportLlmConfig,
) -> Result<(), Error> {
    let conn = state.db.lock().unwrap();
    config.save(&conn)
}

/// Send an assembled report to the user-configured LLM endpoint and return the
/// extracted summary. Reads config under the lock, then makes the HTTP call
/// without holding it.
#[tauri::command]
pub async fn summarize_report(
    state: State<'_, AppState>,
    report_text: String,
    prompt: Option<String>,
) -> Result<String, Error> {
    let cfg = {
        let conn = state.db.lock().unwrap();
        ReportLlmConfig::load(&conn)?
    };
    report_llm::summarize(&cfg, &report_text, prompt.as_deref()).await
}

/// Last-used view + per-view filter selections, stored as an opaque JSON blob
/// the frontend owns the shape of.
#[tauri::command]
pub fn get_ui_state(state: State<'_, AppState>) -> Result<Option<String>, Error> {
    let conn = state.db.lock().unwrap();
    queries::get_config(&conn, "ui_state")
}

#[tauri::command]
pub fn set_ui_state(state: State<'_, AppState>, json: String) -> Result<(), Error> {
    let conn = state.db.lock().unwrap();
    queries::set_config(&conn, "ui_state", &json)
}

#[tauri::command]
pub fn get_tracking_config(state: State<'_, AppState>) -> Result<TrackingConfig, Error> {
    Ok(state.config.read().unwrap().clone())
}

#[tauri::command]
pub fn set_tracking_config(
    state: State<'_, AppState>,
    config: TrackingConfig,
) -> Result<(), Error> {
    {
        let mut conn = state.db.lock().unwrap();
        config.save(&mut conn)?;
    }
    *state.config.write().unwrap() = config;
    Ok(())
}

#[tauri::command]
pub fn get_start_on_boot(app: tauri::AppHandle) -> Result<bool, Error> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().map_err(|e| {
        crate::error::Error::new(crate::error::ErrorKind::Tauri, e.to_string(), &e.to_string())
    })
}

#[tauri::command]
pub fn set_start_on_boot(app: tauri::AppHandle, enabled: bool) -> Result<(), Error> {
    use tauri_plugin_autostart::ManagerExt;
    let manager = app.autolaunch();
    let res = if enabled { manager.enable() } else { manager.disable() };
    res.map_err(|e| {
        crate::error::Error::new(crate::error::ErrorKind::Tauri, e.to_string(), &e.to_string())
    })
}

// ── Database browser ──────────────────────────────────────────────────────────

/// Refresh the cached tracking config after a raw write, so edits to
/// `app_config` / `tracking_rules` apply without a restart (poll interval
/// excepted: the loop reads it once at startup). Best-effort.
fn reload_config_cache(state: &AppState, conn: &rusqlite::Connection) {
    if let Ok(cfg) = TrackingConfig::load(conn) {
        *state.config.write().unwrap_or_else(std::sync::PoisonError::into_inner) = cfg;
    }
}

#[tauri::command]
pub fn db_info(app: AppHandle) -> Result<DbInfo, Error> {
    use tauri::Manager;
    let path = app.path().app_data_dir()?.join(crate::db::DB_FILE);
    let size = |p: &std::path::Path| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
    let mut wal = path.clone().into_os_string();
    wal.push("-wal");
    Ok(DbInfo {
        size_bytes: size(&path),
        wal_bytes: size(std::path::Path::new(&wal)),
        path: path.to_string_lossy().into_owned(),
        sqlite_version: rusqlite::version().to_string(),
    })
}

#[tauri::command]
pub fn db_tables(state: State<'_, AppState>) -> Result<Vec<DbTable>, Error> {
    let conn = util::lock_ok(&state.db);
    browser::list_tables(&conn)
}

#[tauri::command]
pub fn db_table_schema(state: State<'_, AppState>, table: String) -> Result<DbTableSchema, Error> {
    let conn = util::lock_ok(&state.db);
    browser::table_schema(&conn, &table)
}

#[tauri::command]
pub fn db_table_rows(
    state: State<'_, AppState>,
    table: String,
    offset: i64,
    limit: i64,
    order_by: Option<String>,
    desc: Option<bool>,
    where_clause: Option<String>,
) -> Result<DbRowsPage, Error> {
    let conn = util::lock_ok(&state.db);
    browser::table_rows(
        &conn,
        &table,
        offset,
        limit,
        order_by.as_deref(),
        desc.unwrap_or(false),
        where_clause.as_deref(),
    )
}

#[tauri::command]
pub fn db_update_cell(
    state: State<'_, AppState>,
    table: String,
    key: Vec<serde_json::Value>,
    column: String,
    value: serde_json::Value,
) -> Result<usize, Error> {
    let conn = util::lock_ok(&state.db);
    let n = browser::update_cell(&conn, &table, &key, &column, &value)?;
    reload_config_cache(&state, &conn);
    Ok(n)
}

#[tauri::command]
pub fn db_insert_row(
    state: State<'_, AppState>,
    table: String,
    values: serde_json::Map<String, serde_json::Value>,
) -> Result<i64, Error> {
    let conn = util::lock_ok(&state.db);
    let id = browser::insert_row(&conn, &table, &values)?;
    reload_config_cache(&state, &conn);
    Ok(id)
}

#[tauri::command]
pub fn db_delete_rows(
    state: State<'_, AppState>,
    table: String,
    keys: Vec<Vec<serde_json::Value>>,
) -> Result<usize, Error> {
    let mut conn = util::lock_ok(&state.db);
    let n = browser::delete_rows(&mut conn, &table, &keys)?;
    reload_config_cache(&state, &conn);
    Ok(n)
}

#[tauri::command]
pub fn db_sql_is_readonly(state: State<'_, AppState>, sql: String) -> bool {
    let conn = util::lock_ok(&state.db);
    browser::sql_is_readonly(&conn, &sql)
}

#[tauri::command]
pub fn db_execute(state: State<'_, AppState>, sql: String) -> Result<DbQueryResult, Error> {
    let mut conn = util::lock_ok(&state.db);
    let res = browser::execute_sql(&mut conn, &sql)?;
    reload_config_cache(&state, &conn);
    Ok(res)
}
