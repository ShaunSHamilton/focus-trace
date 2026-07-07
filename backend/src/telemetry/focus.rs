//! Foreground-window tracking: attribute focus time to the owning exe and to
//! its current window title (e.g. the active browser tab's page title).

use crate::telemetry::FinishedFocus;
use sysinfo::System;

/// The foreground app, window title, browser profile, and URL for a tick.
pub type Foreground = (String, Option<String>, Option<String>, Option<String>);

/// Raw foreground info before profile resolution: exe, title, owned cmdline, url.
pub type ForegroundRaw = (
    String,
    Option<String>,
    Vec<std::ffi::OsString>,
    Option<String>,
);

/// Tracks the focused (exe, title, profile, url) tuple and when the current span began.
#[derive(Debug, Default)]
pub struct FocusTracker {
    current_exe: Option<String>,
    current_title: Option<String>,
    current_profile: Option<String>,
    current_url: Option<String>,
    span_start: i64,
    /// The previous tick's foreground was unresolvable (one-tick grace consumed).
    missed: bool,
}

impl FocusTracker {
    pub fn new() -> Self {
        Self::default()
    }

    /// Feed the current foreground (exe, title, profile, url). Returns a finished session when
    /// focus moves to a different exe, window title, browser profile, or URL.
    ///
    /// A single unresolvable foreground (`None`) keeps the current span open:
    /// `GetForegroundWindow` is briefly null mid-switch, and just-launched or
    /// access-denied processes can't always be resolved for one tick. Only a
    /// second consecutive miss closes the span.
    pub fn update(&mut self, fg: Option<Foreground>, now: i64) -> Option<FinishedFocus> {
        if fg.is_none() && self.current_exe.is_some() && !self.missed {
            self.missed = true;
            return None;
        }
        self.missed = false;
        let (exe, title, profile, url) = match fg {
            Some((e, t, p, u)) => (Some(e), t, p, u),
            None => (None, None, None, None),
        };
        if exe == self.current_exe
            && title == self.current_title
            && profile == self.current_profile
            && url == self.current_url
        {
            return None;
        }
        let finished = self.finish(now);
        self.current_exe = exe;
        self.current_title = title;
        self.current_profile = profile;
        self.current_url = url;
        finished
    }

    /// Unconditionally close the open span (forced flush, e.g. on app exit).
    pub fn finish(&mut self, now: i64) -> Option<FinishedFocus> {
        self.missed = false;
        let finished = self.current_exe.take().map(|e| FinishedFocus {
            exe_path: e,
            title: self.current_title.take(),
            browser_profile: self.current_profile.take(),
            url: self.current_url.take(),
            started_at: self.span_start,
            ended_at: now,
            duration: (now - self.span_start).max(0),
        });
        self.span_start = now;
        finished
    }

    /// The open span as of `now`. Persisted as a checkpoint every tick so a
    /// crash or kill loses at most one poll interval.
    pub fn current(&self, now: i64) -> Option<FinishedFocus> {
        self.current_exe.as_ref().map(|e| FinishedFocus {
            exe_path: e.clone(),
            title: self.current_title.clone(),
            browser_profile: self.current_profile.clone(),
            url: self.current_url.clone(),
            started_at: self.span_start,
            ended_at: now,
            duration: (now - self.span_start).max(0),
        })
    }
}

/// Resolve the foreground window's owning process to (exe, title, owned cmdline).
/// Returns owned data so the caller can release the system borrow before doing
/// further lookups (e.g. browser profile resolution).
#[cfg(windows)]
pub fn foreground_window(system: &System) -> Option<ForegroundRaw> {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
    };

    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() {
        return None;
    }
    let mut pid: u32 = 0;
    let tid = unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if tid == 0 || pid == 0 {
        return None;
    }
    let proc = system.process(sysinfo::Pid::from_u32(pid))?;
    let exe = proc.exe()?.to_string_lossy().into_owned();
    let cmd = proc.cmd().to_vec();

    // Window title (the active tab's page title for browsers). Empty -> None.
    let title = unsafe {
        let len = GetWindowTextLengthW(hwnd);
        if len > 0 {
            let mut buf = vec![0u16; len as usize + 1];
            let n = GetWindowTextW(hwnd, &mut buf);
            (n > 0).then(|| String::from_utf16_lossy(&buf[..n as usize]))
        } else {
            None
        }
    };

    let url = super::browser::extract_url(&exe, hwnd);

    Some((exe, title, cmd, url))
}

#[cfg(not(windows))]
pub fn foreground_window(_system: &System) -> Option<ForegroundRaw> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fg(exe: &str) -> Option<Foreground> {
        Some((exe.to_string(), Some("t".into()), None, None))
    }

    #[test]
    fn spans_are_contiguous_across_switches() {
        let mut t = FocusTracker::new();
        assert!(t.update(fg("a"), 0).is_none());
        let s = t.update(fg("b"), 5).unwrap();
        assert_eq!(
            (s.exe_path.as_str(), s.started_at, s.ended_at, s.duration),
            ("a", 0, 5, 5)
        );
        let s = t.update(fg("a"), 10).unwrap();
        assert_eq!((s.exe_path.as_str(), s.started_at, s.ended_at), ("b", 5, 10));
    }

    #[test]
    fn single_missed_foreground_keeps_span_open() {
        let mut t = FocusTracker::new();
        t.update(fg("a"), 0);
        assert!(t.update(None, 5).is_none()); // grace tick
        assert!(t.update(fg("a"), 10).is_none()); // same app: span continues
        let s = t.finish(15).unwrap();
        assert_eq!((s.started_at, s.ended_at, s.duration), (0, 15, 15));
    }

    #[test]
    fn second_consecutive_miss_closes_span() {
        let mut t = FocusTracker::new();
        t.update(fg("a"), 0);
        assert!(t.update(None, 5).is_none());
        let s = t.update(None, 10).unwrap();
        assert_eq!((s.exe_path.as_str(), s.ended_at), ("a", 10));
        assert!(t.current(15).is_none());
    }

    #[test]
    fn miss_then_switch_attributes_gap_to_previous_app() {
        let mut t = FocusTracker::new();
        t.update(fg("a"), 0);
        assert!(t.update(None, 5).is_none());
        let s = t.update(fg("b"), 10).unwrap();
        assert_eq!((s.exe_path.as_str(), s.started_at, s.ended_at), ("a", 0, 10));
    }

    #[test]
    fn current_checkpoints_open_span_without_closing_it() {
        let mut t = FocusTracker::new();
        t.update(fg("a"), 0);
        let c = t.current(7).unwrap();
        assert_eq!((c.started_at, c.ended_at, c.duration), (0, 7, 7));
        assert!(t.update(fg("a"), 10).is_none());
        let s = t.finish(12).unwrap();
        assert_eq!((s.started_at, s.duration), (0, 12));
    }
}
