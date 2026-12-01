# CHANGELOG

## Unreleased

### Added

- Database page: browse every table and view of the app database with paging, sorting and a raw `WHERE` filter; edit cells inline, insert rows and delete selected rows; inspect columns, indexes and `CREATE` statements; run raw SQL (scripts run in one transaction, writes ask for confirmation).
- Focus view: "Group in focus, by time of day" heatmap - one row per day, one column per 15m/30m/1h slot of the local clock, each cell colored by the group that held focus longest in that slot and faded by how much of the slot went idle. Also available as a dashboard panel ("Group in focus by time of day").
- Splash screen during startup showing the current init step (opening database, compacting old data, reading processes), or the error if startup fails.

### Fixed

- Window no longer shows "Not Responding" while starting: database open, migrations and rollup now run off the main thread.

## [1.8.0]

### Added

- Settings: toggle to start Focus Trace when Windows starts, defaulting to off.

## [1.7.0]

### Added

- The current view and each view's filter selections (time range, group-by, dimension, report options, app-list sort) now persist across navigation and app restarts.

## [1.6.1]

### Fixed

- Focus sessions on exes excluded from resource tracking (File Explorer, Alt-Tab/Start shell surfaces, UWP frame hosts, other `C:\Windows` processes) were silently dropped at persist time; the app row is now created on demand so all focus time is recorded.
- A single unresolvable foreground tick (mid-switch, just-launched, or access-denied process) no longer chops the current focus span; it only closes after two consecutive misses.
- The in-progress focus span is now checkpointed to the database every tick and flushed on app exit, so a crash loses at most one poll interval (previously the entire open span, and always the final session of a run) and "today so far" views include the current session.
- A panic in the telemetry poll thread no longer silently stops all recording; ticks are isolated and the loop continues.
- The live focused-app id now resolves for apps outside the current tick's process aggregate.

### Changed

- Removed leftover debug prints from the poll loop, URL/profile extraction, and filter-option queries.

## [1.6.0]

### Added

- Report view: build an activity report for any time range with selectable sections, session columns, and group filters, then copy or download it as CSV, Markdown, or JSON.
- Summarize a report via a configurable LLM HTTP endpoint (URL, headers, request-body template, and response path), set up in Settings and defaulting to a local Ollama instance.

## [1.4.1]

### Added

- Focus view breakdown card can now switch between top by title, URL, executable, and browser profile.

### Fixed

- Browser URL extraction now correctly casts the UIA pattern to `IUIAutomationValuePattern` (client-side) instead of `IValueProvider` (provider-side), fixing `E_NOINTERFACE` errors that prevented URLs from being captured.

### Changed

- Top window titles bars now use the colour of the matched group instead of the default accent colour.

## [1.2.1]

### Fixed

- Chrome 2022+ runs all profiles in a single browser process, so `--profile-directory` is absent from the cmdline unless Chrome was launched via a profile-specific shortcut. Fall back to reading `profile.last_used` from the browser's Local State file, which Chrome updates whenever a profile window receives focus.

## [1.2.0]

### Added

- Ability to track browser URLs
- Group by Chromium profile

## [1.1.0]

### Added

- Custom dashboards
- Custom groups

## [1.0.0]

Initial release. Windows only support.

- Per-window-title focus tracking (e.g. browser tab / page titles): focus time is attributed to the active window title, with a per-app drill-down and a top-titles view.
- Updater
- Rust edition 2024; telemetry backend via `sysinfo` (per-app CPU/memory/disk, run time) and the `windows` crate (foreground-window focus tracking, adapter-level Wi-Fi vs Ethernet network counters).
- Embedded SQLite (`rusqlite`, bundled) with normalized schema, daily rollups, and raw-sample retention.
- Tauri IPC commands + a `telemetry-update` event feeding a React 19 / Tailwind v4 / Recharts dashboard (dashboard, applications, app detail, network, focus, settings).
- Configurable tracking: ignores Windows system processes by default, with per-exe force-track / ignore rules.
