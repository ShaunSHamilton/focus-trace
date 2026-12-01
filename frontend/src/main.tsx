import React from "react";
import ReactDOM from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { App } from "./app";
import { startupStatus } from "./lib/ipc";
import type { StartupStatus } from "./lib/types";
import { UiStateProvider } from "./lib/ui-state";
import "./styles.css";

/**
 * Resolve once backend init (DB open, rollup, etc.) finishes, updating the
 * static splash in index.html with each stage. Listener is registered before
 * the status query so no transition is missed.
 */
async function waitForBackend(): Promise<void> {
  const stageEl = document.getElementById("splash-stage");
  let done = false;
  let unlisten: (() => void) | undefined;

  return new Promise<void>((resolve, reject) => {
    const handle = (s: StartupStatus) => {
      if (done) return;
      if (s.error) {
        done = true;
        unlisten?.();
        reject(new Error(s.error));
      } else if (s.ready) {
        done = true;
        unlisten?.();
        resolve();
      } else if (stageEl) {
        stageEl.textContent = s.stage;
      }
    };
    listen<StartupStatus>("startup-status", (e) => handle(e.payload))
      .then((u) => {
        unlisten = u;
        if (done) u();
        return startupStatus();
      })
      .then(handle)
      .catch(reject);
  });
}

waitForBackend()
  .then(() => {
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <UiStateProvider>
          <App />
        </UiStateProvider>
      </React.StrictMode>,
    );
  })
  .catch((e: unknown) => {
    document.getElementById("splash")?.classList.add("failed");
    const stageEl = document.getElementById("splash-stage");
    if (stageEl) {
      stageEl.textContent = `Startup failed:\n${e instanceof Error ? e.message : String(e)}`;
    }
  });
