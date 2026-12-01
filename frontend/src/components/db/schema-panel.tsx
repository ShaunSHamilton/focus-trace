import { useCommand } from "../../hooks/use-command";
import { dbTableSchema } from "../../lib/ipc";
import { Card } from "../card";

const ORIGIN: Record<string, string> = { c: "CREATE INDEX", u: "UNIQUE", pk: "PRIMARY KEY" };

export function SchemaPanel({ table }: { table: string }) {
  const { data, error, loading } = useCommand(() => dbTableSchema(table), [table]);

  if (error) return <p className="font-mono text-xs text-red-400">{error}</p>;
  if (loading || !data) return <p className="text-sm text-neutral-500">Loading…</p>;

  const keyLabel =
    data.kind === "view"
      ? "none (view, read-only)"
      : data.withoutRowid
        ? `${data.keyColumns.join(", ")} (WITHOUT ROWID)`
        : "rowid";

  return (
    <div className="flex flex-col gap-4">
      <Card title="Columns" action={<span className="text-xs text-neutral-500">Row key: {keyLabel}</span>}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-neutral-500">
              <th className="py-1.5 pr-3 font-medium">#</th>
              <th className="py-1.5 pr-3 font-medium">Name</th>
              <th className="py-1.5 pr-3 font-medium">Type</th>
              <th className="py-1.5 pr-3 font-medium">Not null</th>
              <th className="py-1.5 pr-3 font-medium">Default</th>
              <th className="py-1.5 font-medium">PK</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {data.columns.map((c) => (
              <tr key={c.cid} className="border-t border-[#1f1f1f]">
                <td className="py-1.5 pr-3 text-neutral-600">{c.cid}</td>
                <td className="py-1.5 pr-3">{c.name}</td>
                <td className="py-1.5 pr-3 text-neutral-400">{c.declType || "—"}</td>
                <td className="py-1.5 pr-3">{c.notNull ? "✓" : ""}</td>
                <td className="py-1.5 pr-3 text-neutral-400">{c.defaultValue ?? ""}</td>
                <td className="py-1.5">{c.pk > 0 ? c.pk : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Indexes">
        {data.indexes.length === 0 ? (
          <p className="text-xs text-neutral-500">No indexes.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-neutral-500">
                <th className="py-1.5 pr-3 font-medium">Name</th>
                <th className="py-1.5 pr-3 font-medium">Columns</th>
                <th className="py-1.5 pr-3 font-medium">Unique</th>
                <th className="py-1.5 font-medium">Origin</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {data.indexes.map((ix) => (
                <tr key={ix.name} className="border-t border-[#1f1f1f]" title={ix.sql ?? undefined}>
                  <td className="py-1.5 pr-3">{ix.name}</td>
                  <td className="py-1.5 pr-3 text-neutral-400">{ix.columns.join(", ")}</td>
                  <td className="py-1.5 pr-3">{ix.unique ? "✓" : ""}</td>
                  <td className="py-1.5 text-neutral-400">{ORIGIN[ix.origin] ?? ix.origin}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Definition">
        <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs text-neutral-300">
          {data.sql ?? "—"}
        </pre>
      </Card>
    </div>
  );
}
