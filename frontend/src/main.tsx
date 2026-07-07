import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app";
import { UiStateProvider } from "./lib/ui-state";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UiStateProvider>
      <App />
    </UiStateProvider>
  </React.StrictMode>,
);
