import type { DbValue } from "../../lib/types";

export const INPUT_CLASS =
  "rounded-lg border border-[#262626] bg-[#0f0f0f] px-2.5 py-1.5 text-sm text-neutral-200 outline-none focus:border-[#3b82f6]";

export const BUTTON_CLASS =
  "rounded-lg border border-[#262626] px-2.5 py-1 text-xs text-neutral-300 hover:bg-[#1c1c1c] disabled:opacity-40";

export const PRIMARY_BUTTON_CLASS =
  "rounded-lg bg-[#4f9dff] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50";

export const isBlob = (v: DbValue): v is { blob: number } =>
  typeof v === "object" && v !== null;

/** Plain-text form of a value (used for editing and tooltips). */
export function valueText(v: DbValue): string {
  if (v === null) return "";
  if (isBlob(v)) return `<BLOB ${v.blob} B>`;
  return String(v);
}

/** SQLite column affinity from a declared type (sqlite.org/datatype3.html §3.1). */
export function affinity(declType: string): "integer" | "text" | "blob" | "real" | "numeric" {
  const t = declType.toUpperCase();
  if (t.includes("INT")) return "integer";
  if (t.includes("CHAR") || t.includes("CLOB") || t.includes("TEXT")) return "text";
  if (t === "" || t.includes("BLOB")) return "blob";
  if (t.includes("REAL") || t.includes("FLOA") || t.includes("DOUB")) return "real";
  return "numeric";
}

/** Typed input -> value to write: numeric-affinity columns get numbers when parseable. */
export function coerce(text: string, declType: string): DbValue {
  const a = affinity(declType);
  if (a === "text" || a === "blob") return text;
  const trimmed = text.trim();
  if (trimmed === "") return text;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : text;
}

export function CellValue({ value }: { value: DbValue }) {
  if (value === null) return <span className="italic text-neutral-600">NULL</span>;
  if (isBlob(value)) return <span className="italic text-neutral-500">BLOB {value.blob} B</span>;
  if (typeof value === "number") return <span className="tabular-nums text-[#93c5fd]">{value}</span>;
  return <>{value}</>;
}

/** Read-only result grid (SQL console output). */
export function ResultTable({ columns, rows }: { columns: string[]; rows: DbValue[][] }) {
  return (
    <div className="max-h-[60vh] overflow-auto rounded-xl border border-[#262626]">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-[#141414]">
          <tr className="text-left text-xs text-neutral-500">
            {columns.map((c, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-[#1f1f1f] hover:bg-[#141414]">
              {r.map((v, j) => (
                <td
                  key={j}
                  title={valueText(v)}
                  className="max-w-[28rem] truncate whitespace-nowrap px-3 py-1.5 font-mono text-xs"
                >
                  <CellValue value={v} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Quote a SQLite identifier (mirrors backend `quote_ident`). */
export const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;
