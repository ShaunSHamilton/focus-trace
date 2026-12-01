import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ViewName } from "../components/app-layout";
import { getUiState, setUiState } from "./ipc";
import type { CustomRange, RangeKey } from "./range";
import type { ReportFormat } from "./report";
import type { FocusDimension } from "./types";

type FocusFilters = {
  rangeKey: RangeKey;
  custom?: CustomRange;
  groupBy: "app" | "group";
  dim: FocusDimension;
};

type RangeFilters = { rangeKey: RangeKey; custom?: CustomRange };

type ReportFilters = {
  rangeKey: RangeKey;
  custom?: CustomRange;
  format: ReportFormat;
  sections: { byApp: boolean; byGroup: boolean; sessions: boolean };
  enabledCols: string[];
  excludedGroups: string[];
};

type AppListFilters = { sort: string; asc: boolean };

export type DbTab = "data" | "schema" | "sql";

type DatabaseState = { table?: string; tab: DbTab; pageSize: number; sql: string };

type UiState = {
  view: ViewName;
  focus: FocusFilters;
  network: RangeFilters;
  report: ReportFilters;
  appList: AppListFilters;
  database: DatabaseState;
};

const DEFAULT_STATE: UiState = {
  view: "dashboard",
  focus: { rangeKey: "24h", custom: undefined, groupBy: "app", dim: "title" },
  network: { rangeKey: "24h", custom: undefined },
  report: {
    rangeKey: "24h",
    custom: undefined,
    format: "csv",
    sections: { byApp: true, byGroup: true, sessions: true },
    enabledCols: [],
    excludedGroups: [],
  },
  appList: { sort: "totalFocusSecs", asc: false },
  database: { table: undefined, tab: "data", pageSize: 100, sql: "" },
};

type UiStateCtx = {
  state: UiState;
  ready: boolean;
  setView: (v: ViewName) => void;
  setFocus: (patch: Partial<FocusFilters>) => void;
  setNetwork: (patch: Partial<RangeFilters>) => void;
  setReport: (patch: Partial<ReportFilters>) => void;
  setAppList: (patch: Partial<AppListFilters>) => void;
  setDatabase: (patch: Partial<DatabaseState>) => void;
};

const Ctx = createContext<UiStateCtx | null>(null);

function mergeDefaults(parsed: Partial<UiState>): UiState {
  return {
    view: parsed.view ?? DEFAULT_STATE.view,
    focus: { ...DEFAULT_STATE.focus, ...parsed.focus },
    network: { ...DEFAULT_STATE.network, ...parsed.network },
    report: {
      ...DEFAULT_STATE.report,
      ...parsed.report,
      sections: { ...DEFAULT_STATE.report.sections, ...parsed.report?.sections },
    },
    appList: { ...DEFAULT_STATE.appList, ...parsed.appList },
    database: { ...DEFAULT_STATE.database, ...parsed.database },
  };
}

export function UiStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UiState>(DEFAULT_STATE);
  const [ready, setReady] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    getUiState()
      .then((raw) => {
        if (raw) setState(mergeDefaults(JSON.parse(raw)));
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      setUiState(JSON.stringify(state)).catch(() => {});
    }, 250);
    return () => window.clearTimeout(saveTimer.current);
  }, [state, ready]);

  const setView = (v: ViewName) => setState((s) => ({ ...s, view: v }));
  const setFocus = (patch: Partial<FocusFilters>) =>
    setState((s) => ({ ...s, focus: { ...s.focus, ...patch } }));
  const setNetwork = (patch: Partial<RangeFilters>) =>
    setState((s) => ({ ...s, network: { ...s.network, ...patch } }));
  const setReport = (patch: Partial<ReportFilters>) =>
    setState((s) => ({ ...s, report: { ...s.report, ...patch } }));
  const setAppList = (patch: Partial<AppListFilters>) =>
    setState((s) => ({ ...s, appList: { ...s.appList, ...patch } }));
  const setDatabase = (patch: Partial<DatabaseState>) =>
    setState((s) => ({ ...s, database: { ...s.database, ...patch } }));

  return (
    <Ctx.Provider
      value={{ state, ready, setView, setFocus, setNetwork, setReport, setAppList, setDatabase }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useUiState() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useUiState must be used within UiStateProvider");
  return ctx;
}
