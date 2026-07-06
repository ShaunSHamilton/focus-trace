// Client-side assembly + serialization of the activity report. No new deps.

import { formatDateTime, formatDuration } from "./format";
import type {
  FocusGroupSummaryRow,
  FocusSummaryRow,
  SessionDetailRow,
} from "./types";

export type ReportFormat = "csv" | "markdown" | "json";

/** Selectable columns for the per-session detail table. `default` ones are on initially. */
export interface ColumnDef {
  key: keyof SessionDetailRow;
  label: string;
  default: boolean;
  /** Rendered value for CSV/Markdown (JSON keeps raw values). */
  render: (row: SessionDetailRow) => string;
}

export const SESSION_COLUMNS: ColumnDef[] = [
  { key: "startedAt", label: "Start", default: true, render: (r) => formatDateTime(r.startedAt) },
  { key: "endedAt", label: "End", default: true, render: (r) => formatDateTime(r.endedAt) },
  { key: "duration", label: "Duration", default: true, render: (r) => formatDuration(r.duration) },
  { key: "appName", label: "App", default: true, render: (r) => r.appName },
  { key: "title", label: "Title", default: true, render: (r) => r.title },
  { key: "groupName", label: "Group", default: true, render: (r) => r.groupName },
  { key: "url", label: "URL", default: false, render: (r) => r.url ?? "" },
  { key: "browserProfile", label: "Profile", default: false, render: (r) => r.browserProfile ?? "" },
  { key: "exePath", label: "Executable", default: false, render: (r) => r.exePath },
];

export interface ReportInput {
  from: number;
  to: number;
  sessions: SessionDetailRow[];
  byApp: FocusSummaryRow[];
  byGroup: FocusGroupSummaryRow[];
  columns: ColumnDef[];
  sections: { byApp: boolean; byGroup: boolean; sessions: boolean };
  truncated: boolean;
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function mdCell(v: string): string {
  return v.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/** CSV of the session detail rows for the selected columns. */
export function sessionsToCsv(rows: SessionDetailRow[], columns: ColumnDef[]): string {
  const header = columns.map((c) => csvCell(c.label)).join(",");
  const body = rows.map((r) => columns.map((c) => csvCell(c.render(r))).join(",")).join("\n");
  return body ? `${header}\n${body}` : header;
}

/** Markdown table of the session detail rows for the selected columns. */
export function sessionsToMarkdown(rows: SessionDetailRow[], columns: ColumnDef[]): string {
  const header = `| ${columns.map((c) => mdCell(c.label)).join(" | ")} |`;
  const sep = `| ${columns.map(() => "---").join(" | ")} |`;
  const body = rows.map((r) => `| ${columns.map((c) => mdCell(c.render(r))).join(" | ")} |`).join("\n");
  return body ? `${header}\n${sep}\n${body}` : `${header}\n${sep}`;
}

function rangeLabel(from: number, to: number): string {
  return `${formatDateTime(from)} — ${formatDateTime(to)}`;
}

/** Full report as a CSV document (summary sections as comment-prefixed blocks + session table). */
export function toCsv(input: ReportInput): string {
  const parts: string[] = [`# Activity report,${rangeLabel(input.from, input.to)}`];
  if (input.sections.byApp) {
    parts.push("\n# Focus by app", "App,Focus", ...input.byApp.map((r) => `${csvCell(r.name)},${formatDuration(r.focusSecs)}`));
  }
  if (input.sections.byGroup) {
    parts.push("\n# Focus by group", "Group,Focus", ...input.byGroup.map((r) => `${csvCell(r.name)},${formatDuration(r.focusSecs)}`));
  }
  if (input.sections.sessions) {
    parts.push("\n# Sessions", sessionsToCsv(input.sessions, input.columns));
    if (input.truncated) parts.push(`# note: session list truncated at ${input.sessions.length} rows`);
  }
  return parts.join("\n");
}

/** Full report as a Markdown document. */
export function toMarkdown(input: ReportInput): string {
  const parts: string[] = [`# Activity report`, `_${rangeLabel(input.from, input.to)}_`];
  if (input.sections.byApp) {
    parts.push("\n## Focus by app", "| App | Focus |", "| --- | --- |", ...input.byApp.map((r) => `| ${mdCell(r.name)} | ${formatDuration(r.focusSecs)} |`));
  }
  if (input.sections.byGroup) {
    parts.push("\n## Focus by group", "| Group | Focus |", "| --- | --- |", ...input.byGroup.map((r) => `| ${mdCell(r.name)} | ${formatDuration(r.focusSecs)} |`));
  }
  if (input.sections.sessions) {
    parts.push("\n## Sessions", sessionsToMarkdown(input.sessions, input.columns));
    if (input.truncated) parts.push(`\n> Session list truncated at ${input.sessions.length} rows.`);
  }
  return parts.join("\n");
}

/** Full report as JSON. Sessions keep only the selected columns' raw fields. */
export function toJson(input: ReportInput): string {
  const keys = input.columns.map((c) => c.key);
  const out: Record<string, unknown> = {
    range: { from: input.from, to: input.to },
    truncated: input.truncated,
  };
  if (input.sections.byApp) out.byApp = input.byApp;
  if (input.sections.byGroup) out.byGroup = input.byGroup;
  if (input.sections.sessions) {
    out.sessions = input.sessions.map((r) => {
      const o: Record<string, unknown> = {};
      for (const k of keys) o[k] = r[k];
      return o;
    });
  }
  return JSON.stringify(out, null, 2);
}

export function serialize(input: ReportInput, format: ReportFormat): string {
  switch (format) {
    case "csv":
      return toCsv(input);
    case "markdown":
      return toMarkdown(input);
    case "json":
      return toJson(input);
  }
}

export const FORMAT_EXT: Record<ReportFormat, string> = {
  csv: "csv",
  markdown: "md",
  json: "json",
};
