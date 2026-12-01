import { useState } from "react";
import { errorMessage } from "../../hooks/use-command";
import { dbExecute, dbSqlIsReadonly } from "../../lib/ipc";
import type { DbQueryResult } from "../../lib/types";
import { BUTTON_CLASS, INPUT_CLASS, PRIMARY_BUTTON_CLASS, ResultTable, quoteIdent } from "./cells";

/**
 * Free-form SQL runner. Scripts run in one transaction; statements that may
 * write ask for confirmation first. Shows the last result set.
 */
export function SqlConsole({
  sql,
  onSqlChange,
  table,
  onWrite,
}: {
  sql: string;
  onSqlChange: (sql: string) => void;
  /** Currently selected table, for the quick-insert template. */
  table?: string;
  onWrite: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DbQueryResult | undefined>();
  const [error, setError] = useState<string | undefined>();

  const run = async () => {
    if (!sql.trim() || running) return;
    setRunning(true);
    setError(undefined);
    try {
      const readonly = await dbSqlIsReadonly(sql);
      if (!readonly && !window.confirm("This SQL may modify the database. Run it?")) return;
      const r = await dbExecute(sql);
      setResult(r);
      if (!readonly) onWrite();
    } catch (e) {
      setResult(undefined);
      setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <textarea
        value={sql}
        onChange={(e) => onSqlChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            run();
          }
        }}
        spellCheck={false}
        rows={8}
        placeholder="SELECT * FROM apps ORDER BY last_seen DESC LIMIT 50;"
        className={`${INPUT_CLASS} w-full resize-y font-mono text-xs leading-relaxed`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={run} disabled={running || !sql.trim()} className={PRIMARY_BUTTON_CLASS}>
          {running ? "Running…" : "Run"}
        </button>
        <span className="text-xs text-neutral-500">Ctrl+Enter</span>
        {table && (
          <button
            onClick={() => onSqlChange(`SELECT * FROM ${quoteIdent(table)} LIMIT 100;`)}
            className={BUTTON_CLASS}
          >
            SELECT from {table}
          </button>
        )}
        <span className="ml-auto text-xs text-neutral-500">
          Multiple statements run in one transaction. Results capped at 1000 rows.
        </span>
      </div>

      {error && (
        <pre className="whitespace-pre-wrap rounded-lg border border-red-950 bg-red-950/20 p-3 font-mono text-xs text-red-300">
          {error}
        </pre>
      )}

      {result && (
        <>
          <p className="text-xs text-neutral-400">
            {result.statements} statement{result.statements === 1 ? "" : "s"} ·{" "}
            {result.columns.length > 0 && `${result.rows.length} row${result.rows.length === 1 ? "" : "s"} returned · `}
            {result.rowsAffected} row{result.rowsAffected === 1 ? "" : "s"} affected ·{" "}
            {result.elapsedMs.toFixed(1)} ms
            {result.truncated && <span className="text-[#fbbf24]"> · truncated to first 1000 rows</span>}
          </p>
          {result.columns.length > 0 && <ResultTable columns={result.columns} rows={result.rows} />}
        </>
      )}
    </div>
  );
}
