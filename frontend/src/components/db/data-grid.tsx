import { useEffect, useState } from "react";
import { errorMessage, useCommand } from "../../hooks/use-command";
import { dbDeleteRows, dbInsertRow, dbTableRows, dbUpdateCell } from "../../lib/ipc";
import type { DbRow, DbValue } from "../../lib/types";
import {
  BUTTON_CLASS,
  CellValue,
  INPUT_CLASS,
  PRIMARY_BUTTON_CLASS,
  coerce,
  isBlob,
  valueText,
} from "./cells";

const PAGE_SIZES = [25, 50, 100, 250, 500, 1000];

type Editing = { row: number; col: number; text: string };

const rowId = (r: DbRow) => JSON.stringify(r.key);

/**
 * Paged, sortable, filterable grid over one table with inline cell editing,
 * row insert and multi-row delete. Mount with `key={table}` to reset state.
 */
export function DataGrid({
  table,
  pageSize,
  onPageSizeChange,
  onChanged,
}: {
  table: string;
  pageSize: number;
  onPageSizeChange: (n: number) => void;
  /** Called after any write (row counts may have changed). */
  onChanged: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [orderBy, setOrderBy] = useState<string | undefined>();
  const [desc, setDesc] = useState(false);
  const [whereInput, setWhereInput] = useState("");
  const [where, setWhere] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | undefined>();

  const { data, error, loading, reload } = useCommand(
    () =>
      dbTableRows({
        table,
        offset,
        limit: pageSize,
        orderBy,
        desc,
        whereClause: where || undefined,
      }),
    [table, offset, pageSize, orderBy, desc, where],
  );

  // Selection is per page: keys from other pages are not shown, so never act on them.
  useEffect(() => setSelected(new Set()), [offset, pageSize, orderBy, desc, where]);

  const showRowid = data?.keyColumns.length === 1 && data.keyColumns[0] === "rowid";
  const editable = data?.editable ?? false;

  const run = async (fn: () => Promise<string>) => {
    setStatus(undefined);
    try {
      setStatus({ ok: true, msg: await fn() });
      reload();
      onChanged();
      return true;
    } catch (e) {
      setStatus({ ok: false, msg: errorMessage(e) });
      return false;
    }
  };

  const sortBy = (col: string) => {
    if (orderBy !== col) {
      setOrderBy(col);
      setDesc(false);
    } else if (!desc) setDesc(true);
    else {
      setOrderBy(undefined);
      setDesc(false);
    }
    setOffset(0);
  };

  const applyFilter = () => {
    setWhere(whereInput.trim());
    setOffset(0);
  };

  const commitEdit = async (value: DbValue) => {
    if (!editing || !data) return;
    const row = data.rows[editing.row];
    const column = data.columns[editing.col];
    setEditing(null);
    if (row.values[editing.col] === value) return;
    await run(async () => {
      const n = await dbUpdateCell(table, row.key, column, value);
      return n === 1 ? `Updated ${column}.` : `${n} rows updated.`;
    });
  };

  const deleteSelected = async () => {
    if (!data || selected.size === 0) return;
    const keys = data.rows.filter((r) => selected.has(rowId(r))).map((r) => r.key);
    const ok = window.confirm(
      `Delete ${keys.length} row(s) from "${table}"?\n\nForeign keys with ON DELETE CASCADE also delete dependent rows. This cannot be undone.`,
    );
    if (!ok) return;
    if (await run(async () => `Deleted ${await dbDeleteRows(table, keys)} row(s).`)) {
      setSelected(new Set());
    }
  };

  const toggleRow = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allSelected = !!data && data.rows.length > 0 && data.rows.every((r) => selected.has(rowId(r)));
  const toggleAll = () =>
    setSelected(allSelected || !data ? new Set() : new Set(data.rows.map(rowId)));

  const total = data?.total ?? 0;
  const pageEnd = Math.min(offset + pageSize, total);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-neutral-500">WHERE</span>
        <input
          value={whereInput}
          onChange={(e) => setWhereInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && applyFilter()}
          placeholder="e.g. duration > 60 AND url IS NOT NULL"
          className={`${INPUT_CLASS} min-w-64 flex-1 font-mono text-xs`}
        />
        <button onClick={applyFilter} className={BUTTON_CLASS}>
          Apply
        </button>
        {where && (
          <button
            onClick={() => {
              setWhereInput("");
              setWhere("");
              setOffset(0);
            }}
            className={BUTTON_CLASS}
          >
            Clear
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {editable && (
            <>
              <button onClick={() => setAdding((a) => !a)} className={BUTTON_CLASS}>
                {adding ? "Cancel add" : "+ Add row"}
              </button>
              <button
                onClick={deleteSelected}
                disabled={selected.size === 0}
                className={`${BUTTON_CLASS} hover:border-red-900 hover:text-red-300`}
              >
                Delete {selected.size > 0 ? `(${selected.size})` : ""}
              </button>
            </>
          )}
          <button onClick={reload} className={BUTTON_CLASS} title="Reload rows">
            ↻
          </button>
        </div>
      </div>

      {status && (
        <p className={`text-xs ${status.ok ? "text-neutral-400" : "text-red-400"}`}>{status.msg}</p>
      )}
      {error && <p className="font-mono text-xs text-red-400">{error}</p>}
      {loading && !data && <p className="text-sm text-neutral-500">Loading…</p>}

      {adding && data && (
        <AddRowForm
          columns={data.columns}
          columnTypes={data.columnTypes}
          onCancel={() => setAdding(false)}
          onSubmit={async (values) => {
            const ok = await run(async () => `Inserted row ${await dbInsertRow(table, values)}.`);
            if (ok) setAdding(false);
          }}
        />
      )}

      {data && (
        <div className="max-h-[65vh] overflow-auto rounded-xl border border-[#262626]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-[#141414]">
              <tr className="text-left text-xs text-neutral-500">
                {editable && (
                  <th className="w-8 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      className="accent-[#4f9dff]"
                    />
                  </th>
                )}
                {showRowid && <SortHeader name="rowid" orderBy={orderBy} desc={desc} onSort={sortBy} dim />}
                {data.columns.map((c, i) => (
                  <SortHeader
                    key={c}
                    name={c}
                    type={data.columnTypes[i]}
                    isKey={data.keyColumns.includes(c)}
                    orderBy={orderBy}
                    desc={desc}
                    onSort={sortBy}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, ri) => {
                const id = rowId(r);
                return (
                  <tr
                    key={id + ri}
                    className={`border-t border-[#1f1f1f] ${
                      selected.has(id) ? "bg-[#4f9dff]/10" : "hover:bg-[#141414]"
                    }`}
                  >
                    {editable && (
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          checked={selected.has(id)}
                          onChange={() => toggleRow(id)}
                          className="accent-[#4f9dff]"
                        />
                      </td>
                    )}
                    {showRowid && (
                      <td className="px-3 py-1.5 font-mono text-xs text-neutral-600">{valueText(r.key[0])}</td>
                    )}
                    {r.values.map((v, ci) =>
                      editing?.row === ri && editing.col === ci ? (
                        <td key={ci} className="p-0.5">
                          <CellEditor
                            text={editing.text}
                            onChange={(text) => setEditing({ ...editing, text })}
                            onCommit={() => commitEdit(coerce(editing.text, data.columnTypes[ci]))}
                            onNull={() => commitEdit(null)}
                            onCancel={() => setEditing(null)}
                          />
                        </td>
                      ) : (
                        <td
                          key={ci}
                          title={valueText(v)}
                          onDoubleClick={() =>
                            editable && !isBlob(v) && setEditing({ row: ri, col: ci, text: valueText(v) })
                          }
                          className={`max-w-[28rem] truncate whitespace-nowrap px-3 py-1.5 font-mono text-xs ${
                            editable && !isBlob(v) ? "cursor-text" : ""
                          }`}
                        >
                          <CellValue value={v} />
                        </td>
                      ),
                    )}
                  </tr>
                );
              })}
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={data.columns.length + 2} className="px-3 py-6 text-center text-xs text-neutral-500">
                    No rows.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {data && (
        <div className="flex items-center gap-3 text-xs text-neutral-500">
          <span>
            {total === 0 ? "0" : `${offset + 1}–${pageEnd}`} of {total.toLocaleString()}
          </span>
          <button
            onClick={() => setOffset(Math.max(0, offset - pageSize))}
            disabled={offset === 0}
            className={BUTTON_CLASS}
          >
            ‹ Prev
          </button>
          <button
            onClick={() => setOffset(offset + pageSize)}
            disabled={pageEnd >= total}
            className={BUTTON_CLASS}
          >
            Next ›
          </button>
          <select
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              setOffset(0);
            }}
            className={`${INPUT_CLASS} py-1 text-xs`}
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n} / page
              </option>
            ))}
          </select>
          {editable ? (
            <span className="ml-auto">Double-click a cell to edit. Enter saves, Esc cancels.</span>
          ) : (
            <span className="ml-auto">Read-only (view).</span>
          )}
        </div>
      )}
    </div>
  );
}

function SortHeader({
  name,
  type,
  isKey,
  orderBy,
  desc,
  onSort,
  dim,
}: {
  name: string;
  type?: string;
  isKey?: boolean;
  orderBy?: string;
  desc: boolean;
  onSort: (c: string) => void;
  dim?: boolean;
}) {
  return (
    <th
      onClick={() => onSort(name)}
      title={type || undefined}
      className={`cursor-pointer select-none whitespace-nowrap px-3 py-2 font-medium hover:text-neutral-300 ${
        dim ? "text-neutral-600" : ""
      }`}
    >
      {isKey && <span className="mr-1 text-[#fbbf24]" title="Key column">⚷</span>}
      {name}
      {type && <span className="ml-1.5 font-normal normal-case text-neutral-600">{type.toLowerCase()}</span>}
      {orderBy === name && <span className="ml-1">{desc ? "▼" : "▲"}</span>}
    </th>
  );
}

function CellEditor({
  text,
  onChange,
  onCommit,
  onNull,
  onCancel,
}: {
  text: string;
  onChange: (t: string) => void;
  onCommit: () => void;
  onNull: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onCommit();
          else if (e.key === "Escape") onCancel();
        }}
        onBlur={onCancel}
        className={`${INPUT_CLASS} min-w-48 flex-1 px-2 py-1 font-mono text-xs`}
      />
      {/* mousedown + preventDefault keeps focus in the input so blur doesn't cancel first. */}
      <button
        onMouseDown={(e) => {
          e.preventDefault();
          onNull();
        }}
        className={`${BUTTON_CLASS} px-1.5 py-0.5 text-[10px]`}
        title="Set NULL"
      >
        NULL
      </button>
    </div>
  );
}

function AddRowForm({
  columns,
  columnTypes,
  onSubmit,
  onCancel,
}: {
  columns: string[];
  columnTypes: string[];
  onSubmit: (values: Record<string, DbValue>) => void;
  onCancel: () => void;
}) {
  const [texts, setTexts] = useState<Record<string, string>>({});

  const submit = () => {
    const values: Record<string, DbValue> = {};
    columns.forEach((c, i) => {
      const t = texts[c];
      if (t !== undefined && t !== "") values[c] = coerce(t, columnTypes[i]);
    });
    onSubmit(values);
  };

  return (
    <div className="rounded-xl border border-[#262626] bg-[#161616] p-3">
      <p className="mb-2 text-xs text-neutral-500">Blank fields use the column default.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
        {columns.map((c, i) => (
          <label key={c} className="flex flex-col gap-1">
            <span className="font-mono text-xs text-neutral-400">
              {c} <span className="text-neutral-600">{columnTypes[i].toLowerCase()}</span>
            </span>
            <input
              value={texts[c] ?? ""}
              onChange={(e) => setTexts({ ...texts, [c]: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              className={`${INPUT_CLASS} font-mono text-xs`}
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={onCancel} className={BUTTON_CLASS}>
          Cancel
        </button>
        <button onClick={submit} className={PRIMARY_BUTTON_CLASS}>
          Insert
        </button>
      </div>
    </div>
  );
}
