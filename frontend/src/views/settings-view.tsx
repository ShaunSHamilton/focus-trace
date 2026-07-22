import { useEffect, useState } from "react";
import { Card } from "../components/card";
import { Page } from "../components/page";
import { UpdateChecker } from "../components/update-checker";
import { useCommand } from "../hooks/use-command";
import {
  getReportLlmConfig,
  getStartOnBoot,
  getTrackingConfig,
  restartApp,
  setReportLlmConfig,
  setStartOnBoot,
  setTrackingConfig,
} from "../lib/ipc";
import type { ReportLlmConfig, TrackingConfig } from "../lib/types";

export function SettingsView() {
  const { data, reload } = useCommand(getTrackingConfig, []);
  const [cfg, setCfg] = useState<TrackingConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | undefined>();

  useEffect(() => {
    if (data) setCfg(data);
  }, [data]);

  if (!cfg) {
    return (
      <Page title="Settings">
        <p className="text-sm text-neutral-500">Loading…</p>
      </Page>
    );
  }

  const patch = (p: Partial<TrackingConfig>) => setCfg({ ...cfg, ...p });

  const save = async () => {
    setSaving(true);
    setStatus(undefined);
    try {
      await setTrackingConfig(cfg);
      await reload();
      setStatus("Saved.");
    } catch (e) {
      setStatus(`Error: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page
      title="Settings"
      action={
        <div className="flex items-center gap-3">
          {status && <span className="text-xs text-neutral-400">{status}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="rounded-lg bg-[#4f9dff] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      }
    >
      <Card title="Tracking">
        <label className="flex items-center justify-between py-2">
          <span className="text-sm">
            Ignore Windows system processes
            <span className="block text-xs text-neutral-500">
              Skip executables under %SystemRoot%. Force-track specific ones below to watch
              suspicious processes.
            </span>
          </span>
          <input
            type="checkbox"
            checked={cfg.ignoreSystemProcesses}
            onChange={(e) => patch({ ignoreSystemProcesses: e.target.checked })}
            className="h-4 w-4 accent-[#4f9dff]"
          />
        </label>

        <div className="grid grid-cols-2 gap-4 pt-2">
          <NumberField
            label="Poll interval (seconds)"
            hint="Applies after restart"
            min={1}
            value={cfg.pollSecs}
            onChange={(v) => patch({ pollSecs: v })}
          />
          <NumberField
            label="Raw retention (days)"
            hint="Older samples roll up to daily totals"
            min={1}
            value={cfg.rawRetentionDays}
            onChange={(v) => patch({ rawRetentionDays: v })}
          />
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Force-track (always include)">
          <p className="mb-2 text-xs text-neutral-500">
            Full exe paths to track even if they are system processes.
          </p>
          <ListEditor
            items={cfg.forceTrackExes}
            placeholder="C:\Windows\System32\suspicious.exe"
            onChange={(items) => patch({ forceTrackExes: items })}
          />
        </Card>

        <Card title="Ignore (always exclude)">
          <p className="mb-2 text-xs text-neutral-500">Full exe paths to never track.</p>
          <ListEditor
            items={cfg.ignoreExes}
            placeholder="C:\Path\to\app.exe"
            onChange={(items) => patch({ ignoreExes: items })}
          />
        </Card>
      </div>

      <div className="mt-4 text-xs text-neutral-500">
        Changing the poll interval requires a restart.{" "}
        <button onClick={() => restartApp()} className="text-[#4f9dff] hover:underline">
          Restart now
        </button>
      </div>

      <StartupCard />

      <ReportLlmCard />

      <UpdateChecker />
    </Page>
  );
}

// Defaults target a local Ollama instance (no auth). Swap the model for whatever
// `ollama list` shows; for a cloud API replace the URL, add auth headers, and
// adjust the body/response path.
const LLM_EXAMPLE = {
  url: "http://localhost:11434/api/chat",
  extraHeaders: "",
  bodyTemplate:
    '{\n  "model": "llama3.2",\n  "stream": false,\n  "messages": [\n    { "role": "user", "content": "{{prompt}}\\n\\n{{content}}" }\n  ]\n}',
  responsePath: "/message/content",
};

function StartupCard() {
  const { data, reload } = useCommand(getStartOnBoot, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const toggle = async (checked: boolean) => {
    setPending(true);
    setError(undefined);
    try {
      await setStartOnBoot(checked);
      await reload();
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  };

  return (
    <Card title="Startup" className="mt-4">
      <label className="flex items-center justify-between py-2">
        <span className="text-sm">
          Start Focus Trace when Windows starts
          {error && <span className="block text-xs text-red-400">{error}</span>}
        </span>
        <input
          type="checkbox"
          checked={data ?? false}
          disabled={data === undefined || pending}
          onChange={(e) => toggle(e.target.checked)}
          className="h-4 w-4 accent-[#4f9dff]"
        />
      </label>
    </Card>
  );
}

function ReportLlmCard() {
  const { data, reload } = useCommand(getReportLlmConfig, []);
  const [cfg, setCfg] = useState<ReportLlmConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | undefined>();

  useEffect(() => {
    if (data) setCfg(data);
  }, [data]);

  if (!cfg) return null;

  const patch = (p: Partial<ReportLlmConfig>) => setCfg({ ...cfg, ...p });

  const save = async () => {
    setSaving(true);
    setStatus(undefined);
    try {
      await setReportLlmConfig(cfg);
      await reload();
      setStatus("Saved.");
    } catch (e) {
      setStatus(`Error: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Report LLM endpoint"
      className="mt-4"
      action={
        <div className="flex items-center gap-3">
          {status && <span className="text-xs text-neutral-400">{status}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="rounded-lg border border-[#262626] px-3 py-1.5 text-sm text-neutral-200 hover:bg-[#1c1c1c] disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save endpoint"}
          </button>
        </div>
      }
    >
      <p className="mb-3 text-xs text-neutral-500">
        Used by the Report view's “Summarize” action. The request runs from the backend. The report
        (Markdown) replaces <code className="text-neutral-400">{"{{content}}"}</code> and your prompt
        replaces <code className="text-neutral-400">{"{{prompt}}"}</code> in the body template (both
        JSON-escaped). Note: your activity data is sent to whatever endpoint you configure here.
      </p>
      <div className="flex flex-col gap-3">
        <TextField
          label="Endpoint URL"
          value={cfg.url}
          placeholder={LLM_EXAMPLE.url}
          onChange={(v) => patch({ url: v })}
        />
        <TextArea
          label="Headers (one per line, Name: Value)"
          value={cfg.extraHeaders}
          placeholder="(none for local Ollama)\nAuthorization: Bearer sk-... (for a cloud API)"
          rows={2}
          onChange={(v) => patch({ extraHeaders: v })}
        />
        <TextArea
          label="Request body template (JSON with {{prompt}} / {{content}})"
          value={cfg.bodyTemplate}
          placeholder={LLM_EXAMPLE.bodyTemplate}
          rows={6}
          onChange={(v) => patch({ bodyTemplate: v })}
        />
        <TextField
          label="Response path (JSON pointer; empty = raw response)"
          value={cfg.responsePath}
          placeholder={LLM_EXAMPLE.responsePath}
          onChange={(v) => patch({ responsePath: v })}
        />
      </div>
    </Card>
  );
}

function TextField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-neutral-400">{label}</span>
      <input
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-[#262626] bg-[#0f0f0f] px-2.5 py-1.5 text-sm text-neutral-200 outline-none focus:border-[#3b82f6]"
      />
    </label>
  );
}

function TextArea({
  label,
  value,
  placeholder,
  rows,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  rows: number;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-neutral-400">{label}</span>
      <textarea
        value={value}
        placeholder={placeholder}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-[#262626] bg-[#0f0f0f] px-2.5 py-1.5 font-mono text-xs text-neutral-200 outline-none focus:border-[#3b82f6]"
      />
    </label>
  );
}

function NumberField({
  label,
  hint,
  value,
  min,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm">{label}</span>
      {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
      <input
        type="number"
        min={min}
        value={value}
        onChange={(e) => onChange(Math.max(min ?? 0, Number(e.target.value) || 0))}
        className="mt-1 w-32 rounded-lg border border-[#262626] bg-[#0f0f0f] px-2 py-1 text-sm tabular-nums"
      />
    </label>
  );
}

function ListEditor({
  items,
  placeholder,
  onChange,
}: {
  items: string[];
  placeholder?: string;
  onChange: (items: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v && !items.includes(v)) onChange([...items, v]);
    setDraft("");
  };
  return (
    <div>
      <div className="flex gap-2">
        <input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          className="flex-1 rounded-lg border border-[#262626] bg-[#0f0f0f] px-2 py-1 text-sm"
        />
        <button
          onClick={add}
          className="rounded-lg border border-[#262626] px-3 py-1 text-sm text-neutral-300 hover:bg-[#1c1c1c]"
        >
          Add
        </button>
      </div>
      <ul className="mt-2 flex flex-col gap-1">
        {items.length === 0 && <li className="text-xs text-neutral-600">None.</li>}
        {items.map((it) => (
          <li
            key={it}
            className="flex items-center justify-between gap-2 rounded bg-[#141414] px-2 py-1 text-xs"
          >
            <span className="truncate" title={it}>
              {it}
            </span>
            <button
              onClick={() => onChange(items.filter((x) => x !== it))}
              className="shrink-0 text-neutral-500 hover:text-red-400"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
