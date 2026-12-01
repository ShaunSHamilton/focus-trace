//! Startup progress shared with the frontend splash screen.
//!
//! Heavy init (DB open + migrate, rollup/prune, CPU baseline) runs on a worker
//! thread so the main thread's event loop stays responsive. The frontend gates
//! its UI on `ready`, polling `startup_status` once and then following
//! `startup-status` events.

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

use crate::util;

pub const EVENT: &str = "startup-status";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupStatus {
    /// Human-readable description of the current init step.
    pub stage: String,
    pub ready: bool,
    /// Set if init failed; the app is unusable until restarted.
    pub error: Option<String>,
}

impl Default for StartupStatus {
    fn default() -> Self {
        Self {
            stage: "Starting…".into(),
            ready: false,
            error: None,
        }
    }
}

#[derive(Default)]
pub struct Startup(Mutex<StartupStatus>);

impl Startup {
    pub fn get(&self) -> StartupStatus {
        util::lock_ok(&self.0).clone()
    }
}

fn update(app: &AppHandle, f: impl FnOnce(&mut StartupStatus)) {
    let status = {
        let startup = app.state::<Startup>();
        let mut s = util::lock_ok(&startup.0);
        f(&mut s);
        s.clone()
    };
    let _ = app.emit(EVENT, &status);
}

pub fn stage(app: &AppHandle, stage: &str) {
    update(app, |s| s.stage = stage.into());
}

pub fn ready(app: &AppHandle) {
    update(app, |s| {
        s.stage = "Ready".into();
        s.ready = true;
    });
}

pub fn failed(app: &AppHandle, error: String) {
    update(app, |s| s.error = Some(error));
}
