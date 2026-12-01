import { BUTTON_CLASS } from "../components/db/cells";
import { DataGrid } from "../components/db/data-grid";
import { SchemaPanel } from "../components/db/schema-panel";
import { SqlConsole } from "../components/db/sql-console";
import { Page } from "../components/page";
import { useCommand } from "../hooks/use-command";
import { formatBytes } from "../lib/format";
import { dbInfo, dbTables } from "../lib/ipc";
import { type DbTab, useUiState } from "../lib/ui-state";

const TABS: { key: DbTab; label: string }[] = [
  { key: "data", label: "Data" },
  { key: "schema", label: "Schema" },
  { key: "sql", label: "SQL" },
];

export function DatabaseView() {
  const { state, setDatabase } = useUiState();
  const db = state.database;
  const info = useCommand(dbInfo, []);
  const tables = useCommand(dbTables, []);

  const list = tables.data ?? [];
  // Fall back to the first table if the remembered one no longer exists.
  const table = list.some((t) => t.name === db.table) ? db.table : list[0]?.name;

  const refresh = () => {
    tables.reload();
    info.reload();
  };

  return (
    <Page
      title="Database"
      action={
        <div className="flex items-center gap-3">
          {info.data && (
            <span
              className="max-w-md truncate text-xs text-neutral-500"
              title={`${info.data.path}\nSQLite ${info.data.sqliteVersion}`}
            >
              {info.data.path} · {formatBytes(info.data.sizeBytes)}
              {info.data.walBytes > 0 && ` (+${formatBytes(info.data.walBytes)} WAL)`}
            </span>
          )}
          <button onClick={refresh} className={BUTTON_CLASS} title="Reload tables">
            ↻
          </button>
        </div>
      }
    >
      <p className="mb-4 text-xs text-neutral-500">
        Live app database. Edits apply immediately and cannot be undone. Tracking settings reload after each
        write; the poll interval applies after restart.
      </p>
      {tables.error && <p className="mb-3 font-mono text-xs text-red-400">{tables.error}</p>}

      <div className="flex gap-4">
        <nav className="flex w-48 shrink-0 flex-col gap-0.5">
          {list.map((t) => (
            <button
              key={t.name}
              onClick={() => setDatabase({ table: t.name })}
              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                t.name === table
                  ? "bg-[#1c1c1c] text-neutral-100"
                  : "text-neutral-400 hover:bg-[#161616] hover:text-neutral-200"
              }`}
            >
              <span className="truncate font-mono">
                {t.name}
                {t.kind === "view" && <span className="ml-1 text-[10px] text-neutral-600">view</span>}
              </span>
              <span className="tabular-nums text-neutral-600">{t.rowCount?.toLocaleString() ?? "?"}</span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1">
          <div className="mb-3 flex gap-1 border-b border-[#262626]">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setDatabase({ tab: t.key })}
                className={`-mb-px border-b-2 px-3 py-1.5 text-sm transition ${
                  db.tab === t.key
                    ? "border-[#4f9dff] text-neutral-100"
                    : "border-transparent text-neutral-500 hover:text-neutral-300"
                }`}
              >
                {t.label}
              </button>
            ))}
            {table && db.tab !== "sql" && (
              <span className="ml-auto self-center font-mono text-xs text-neutral-500">{table}</span>
            )}
          </div>

          {db.tab === "data" && table && (
            <DataGrid
              key={table}
              table={table}
              pageSize={db.pageSize}
              onPageSizeChange={(pageSize) => setDatabase({ pageSize })}
              onChanged={refresh}
            />
          )}
          {db.tab === "schema" && table && <SchemaPanel key={table} table={table} />}
          {db.tab === "sql" && (
            <SqlConsole
              sql={db.sql}
              onSqlChange={(sql) => setDatabase({ sql })}
              table={table}
              onWrite={refresh}
            />
          )}
        </div>
      </div>
    </Page>
  );
}
