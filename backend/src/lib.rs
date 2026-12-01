use tauri::{
    App, AppHandle, Emitter, Manager, Window, WindowEvent,
    menu::{Menu, MenuEvent, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};

use std::sync::{Mutex, RwLock};
use std::time::Duration;
use sysinfo::{ProcessesToUpdate, System};

use crate::settings::TrackingConfig;
use crate::state::{AppState, Collectors};
use crate::telemetry::{focus::FocusTracker, network::NetCounters};

mod commands;
mod db;
mod dto;
mod error;
mod focus_groups;
mod report_llm;
mod settings;
mod startup;
mod state;
mod telemetry;
mod util;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(startup::Startup::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            commands::startup_status,
            commands::restart_app,
            commands::hide_window,
            commands::live_snapshot,
            commands::list_apps,
            commands::app_history,
            commands::network_history,
            commands::network_totals,
            commands::focus_summary,
            commands::app_window_focus,
            commands::app_browser_profile_focus,
            commands::app_url_focus,
            commands::window_focus_summary,
            commands::focus_breakdown,
            commands::focus_timeline,
            commands::focus_by_day,
            commands::focus_sessions_detail,
            commands::save_text_file,
            commands::get_report_llm_config,
            commands::set_report_llm_config,
            commands::summarize_report,
            commands::list_focus_groups,
            commands::save_focus_groups,
            commands::focus_filter_options,
            commands::focus_by_group,
            commands::focus_group_timeline,
            commands::focus_group_clock,
            commands::list_dashboards,
            commands::create_dashboard,
            commands::rename_dashboard,
            commands::delete_dashboard,
            commands::save_panels,
            commands::get_tracking_config,
            commands::set_tracking_config,
            commands::get_ui_state,
            commands::set_ui_state,
            commands::get_start_on_boot,
            commands::set_start_on_boot,
            commands::db_info,
            commands::db_tables,
            commands::db_table_schema,
            commands::db_table_rows,
            commands::db_update_cell,
            commands::db_insert_row,
            commands::db_delete_rows,
            commands::db_sql_is_readonly,
            commands::db_execute,
        ])
        .setup(setup)
        .on_window_event(on_window_event)
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            // Flush the open focus span so the final session of a run isn't lost.
            if matches!(event, tauri::RunEvent::Exit) {
                flush_open_focus(app_handle);
            }
        });
}

/// Close and persist the tracker's open span (called on app exit).
fn flush_open_focus(app: &AppHandle) {
    // Absent if the app exits before background init finished.
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let now = util::now_unix();
    let Some(f) = util::lock_ok(&state.collectors).focus.finish(now) else {
        return;
    };
    let row = util::lock_ok(&state.open_focus_row).take();
    if row.is_none() && f.duration <= 0 {
        return;
    }
    let mut conn = util::lock_ok(&state.db);
    if let Err(e) = db::queries::finalize_focus(&mut conn, row, &f) {
        eprintln!("focus flush failed: {e}");
    }
}

fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let open_i = MenuItem::with_id(app, "open", "Open Focus Trace", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_i, &quit_i])?;
    let _tray = TrayIconBuilder::new()
        .menu(&menu)
        .show_menu_on_left_click(false)
        .icon(
            app.default_window_icon()
                .expect("window default icon to exist")
                .clone(),
        )
        .title("Focus Trace")
        .tooltip("Focus Trace")
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(on_tray_icon_event)
        .build(app)?;

    // Heavy init runs off the main thread so the window can paint the splash
    // screen instead of showing "Not Responding".
    let handle = app.handle().clone();
    std::thread::spawn(move || match init_backend(&handle) {
        Ok(poll_secs) => {
            startup::ready(&handle);
            poll_loop(handle, poll_secs);
        }
        Err(e) => {
            eprintln!("startup failed: {e}");
            startup::failed(&handle, e.to_string());
        }
    });

    Ok(())
}

/// Open the DB, roll up old samples, and seed `AppState`. Returns the poll
/// interval. Runs on a worker thread; the frontend holds off calling commands
/// that need `AppState` until `startup::ready`.
fn init_backend(handle: &AppHandle) -> Result<u64, Box<dyn std::error::Error>> {
    startup::stage(handle, "Opening database…");
    let db_path = handle.path().app_data_dir()?.join(db::DB_FILE);
    let mut conn = db::init(&db_path)?;
    let config = TrackingConfig::load(&conn)?;
    let poll_secs = config.poll_secs.max(1);

    // Roll up + prune data left from previous runs before the connection is
    // shared, so nothing can block on the DB lock meanwhile.
    startup::stage(handle, "Compacting old data…");
    let retention = config.raw_retention_days as i64;
    if let Err(e) = db::queries::rollup_and_prune(&mut conn, retention, util::now_unix()) {
        eprintln!("startup rollup failed: {e}");
    }

    // First refresh establishes the CPU baseline; the loop's initial sleep
    // provides the gap before the second refresh yields real CPU percentages.
    startup::stage(handle, "Reading processes…");
    let mut system = System::new();
    system.refresh_processes(ProcessesToUpdate::All, true);

    handle.manage(AppState {
        db: Mutex::new(conn),
        collectors: Mutex::new(Collectors {
            system,
            net: NetCounters::new(),
            focus: FocusTracker::new(),
            browser_profiles: Default::default(),
        }),
        last_snapshot: Mutex::new(None),
        config: RwLock::new(config),
        open_focus_row: Mutex::new(None),
    });

    Ok(poll_secs)
}

/// Background telemetry loop: collect → persist → cache → emit, once per tick.
/// Each tick runs under `catch_unwind` so a stray panic can't silently kill
/// recording for the rest of the session.
fn poll_loop(handle: AppHandle, poll_secs: u64) {
    // Initialize COM for UI Automation (MTA allows CoCreateInstance on this thread).
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let mut last_day = util::utc_midnight(util::now_unix());

    loop {
        std::thread::sleep(Duration::from_secs(poll_secs));
        let tick = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            poll_tick(&handle, poll_secs, &mut last_day)
        }));
        if tick.is_err() {
            eprintln!("poll tick panicked; continuing");
        }
    }
}

/// One telemetry tick: collect → persist → cache → emit.
fn poll_tick(handle: &AppHandle, poll_secs: u64, last_day: &mut i64) {
    let now = util::now_unix();
    let state = handle.state::<AppState>();

    // 1. Collect (blocking syscalls). Build a plain Snapshot, then drop the lock.
    let snapshot = {
        let mut c = util::lock_ok(&state.collectors);
        c.system.refresh_processes(ProcessesToUpdate::All, true);
        let cfg = util::read_ok(&state.config).clone();
        let apps = telemetry::process::aggregate(&c.system, &cfg);
        // Two-step: get raw foreground (releases system borrow), then resolve profile.
        let fg_raw = telemetry::focus::foreground_window(&c.system);
        let fg: Option<telemetry::focus::Foreground> = fg_raw.map(|(exe, title, cmd, url)| {
            let profile = telemetry::browser::extract_profile(&exe, &cmd, &mut c.browser_profiles);
            (exe, title, profile, url)
        });
        let finished = c.focus.update(fg.clone(), now);
        let open_focus = c.focus.current(now);
        let (focused_exe, focused_title) = match fg {
            Some((exe, title, _profile, _url)) => (Some(exe), title),
            None => (None, None),
        };
        let net = telemetry::network::read_and_diff(&mut c.net);
        telemetry::Snapshot {
            ts: now,
            apps,
            net,
            focused_exe,
            focused_title,
            finished_focus: finished,
            open_focus,
        }
    };

    // 2. Persist (one transaction) and build the live payload.
    let live = {
        let open_row = *util::lock_ok(&state.open_focus_row);
        let mut conn = util::lock_ok(&state.db);
        match db::queries::persist_tick(&mut conn, &snapshot, poll_secs as i64, open_row) {
            Ok((ids, focused, open_row)) => {
                *util::lock_ok(&state.open_focus_row) = open_row;
                Some(telemetry::build_live_snapshot(&snapshot, &ids, focused))
            }
            Err(e) => {
                eprintln!("persist_tick failed: {e}");
                None
            }
        }
    };

    // 3. Cache + emit.
    if let Some(live) = live {
        *util::lock_ok(&state.last_snapshot) = Some(live.clone());
        let _ = handle.emit("telemetry-update", &live);
    }

    // 4. Daily rollup + prune at UTC midnight rollover.
    let today = util::utc_midnight(now);
    if today != *last_day {
        *last_day = today;
        let retention = util::read_ok(&state.config).raw_retention_days as i64;
        let mut conn = util::lock_ok(&state.db);
        if let Err(e) = db::queries::rollup_and_prune(&mut conn, retention, now) {
            eprintln!("daily rollup failed: {e}");
        }
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
    };
}

pub fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id.as_ref() {
        "quit" => app.exit(0),
        "open" => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
        _ => {}
    }
}

pub fn on_tray_icon_event(tray: &TrayIcon, event: TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    } = event
    {
        let app = tray.app_handle();
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}
