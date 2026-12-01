import { useState } from "react";
import { AppLayout, type ViewName } from "./components/app-layout";
import type { AppAggregate } from "./lib/types";
import { useUiState } from "./lib/ui-state";
import { AppDetailView } from "./views/app-detail-view";
import { AppListView } from "./views/app-list-view";
import { DashboardView } from "./views/dashboard-view";
import { DashboardsView } from "./views/dashboards-view";
import { DatabaseView } from "./views/database-view";
import { FocusView } from "./views/focus-view";
import { GroupsView } from "./views/groups-view";
import { NetworkView } from "./views/network-view";
import { ReportView } from "./views/report-view";
import { SettingsView } from "./views/settings-view";

export function App() {
  const { state, ready, setView } = useUiState();
  const [selectedApp, setSelectedApp] = useState<AppAggregate | null>(null);

  if (!ready) return null;

  const view = state.view;
  const navigate = (v: ViewName) => {
    setSelectedApp(null);
    setView(v);
  };

  return (
    <AppLayout current={view} onNavigate={navigate}>
      {view === "dashboard" && <DashboardView />}
      {view === "dashboards" && <DashboardsView />}
      {view === "apps" &&
        (selectedApp ? (
          <AppDetailView app={selectedApp} onBack={() => setSelectedApp(null)} />
        ) : (
          <AppListView onSelect={setSelectedApp} />
        ))}
      {view === "network" && <NetworkView />}
      {view === "focus" && <FocusView />}
      {view === "groups" && <GroupsView />}
      {view === "report" && <ReportView />}
      {view === "database" && <DatabaseView />}
      {view === "settings" && <SettingsView />}
    </AppLayout>
  );
}
