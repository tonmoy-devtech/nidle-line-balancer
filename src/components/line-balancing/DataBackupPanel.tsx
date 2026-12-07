// "Data & backup" (Phase 4b, decision D5): health of the layouts saved in this
// browser, unreadable / newer-schema records (kept, never deleted), and backup
// export / import with a preview. All logic lives in layoutDocument.service.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, HardDrive, RefreshCw, Upload } from "lucide-react";
import { browserLayoutService } from "../../services/line-balancing/layoutDocument.service.ts";
import Spinner from "../common/Spinner.tsx";
import type { StorageHealth } from "../../services/line-balancing/storage/layoutRepository.ts";
import type { ImportPreview } from "../../services/line-balancing/storage/backup.ts";

type Message = { kind: "ok" | "error"; text: string; details?: string[] } | null;

const ACTION_LABEL: Record<string, string> = {
  new: "Add",
  identical: "Skip (identical)",
  copy: "Add as copy",
  invalid: "Not imported (invalid)",
  unsupported: "Not imported (newer schema)",
};

const formatChars = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)} M` : n >= 1000 ? `${(n / 1000).toFixed(1)} k` : String(n));

const button =
  "inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-[#232c3d] dark:text-gray-200 dark:hover:bg-[#2a3447]";
const primary = "inline-flex items-center gap-2 rounded-md bg-[#7367f0] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#665be0] disabled:opacity-50";

export default function DataBackupPanel() {
  const service = useMemo(() => browserLayoutService(), []);
  const [health, setHealth] = useState<StorageHealth | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const r = await service.health();
    if (r.ok) setHealth(r.value);
    else setMessage({ kind: "error", text: r.error.message });
  }, [service]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onExport = async () => {
    setBusy(true);
    const r = await service.exportBackup();
    setBusy(false);
    if (!r.ok) return setMessage({ kind: "error", text: r.error.message });
    const url = URL.createObjectURL(new Blob([r.value.text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.value.fileName;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({
      kind: "ok",
      text: `Exported ${r.value.recordCount} version${r.value.recordCount === 1 ? "" : "s"}${r.value.unreadableCount ? ` and the raw text of ${r.value.unreadableCount} unreadable record(s)` : ""} to ${r.value.fileName}.`,
    });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const text = await file.text();
    const r = await service.previewImport(text);
    setBusy(false);
    if (fileInput.current) fileInput.current.value = "";
    if (!r.ok) {
      setPreview(null);
      return setMessage({ kind: "error", text: r.error.message, details: r.error.details });
    }
    setMessage(null);
    setPreview(r.value);
  };

  const onCommit = async () => {
    if (!preview) return;
    setBusy(true);
    const r = await service.commitImport(preview);
    setBusy(false);
    setPreview(null);
    if (!r.ok) return setMessage({ kind: "error", text: r.error.message, details: r.error.details });
    const v = r.value;
    setMessage({ kind: "ok", text: `Import finished: ${v.added} added, ${v.copied} added as copies, ${v.skipped} already present, ${v.rejected} not imported.` });
    void refresh();
  };

  const usagePct = health ? (health.totalUsedChars / health.assumedQuotaChars) * 100 : 0;
  const writable = !!health && health.available && !health.readOnly;
  const importable = preview ? preview.counts.new + preview.counts.copy : 0;

  return (
    <section className="mt-6 overflow-hidden rounded-lg bg-white shadow-sm dark:bg-[#1a2232]" aria-labelledby="data-backup-title">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700">
        <h2 id="data-backup-title" className="flex items-center gap-2 text-sm font-semibold">
          <HardDrive size={16} aria-hidden /> Data &amp; backup
        </h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => void refresh()} disabled={busy}>
            {busy ? <Spinner size="xs" /> : <RefreshCw size={14} aria-hidden />} Refresh
          </button>
          <button type="button" className={button} onClick={() => void onExport()} disabled={busy || !health?.available}>
            <Download size={14} aria-hidden /> Export backup
          </button>
          <button type="button" className={button} onClick={() => fileInput.current?.click()} disabled={busy || !writable}>
            <Upload size={14} aria-hidden /> Import backup
          </button>
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-label="Backup file to import" onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>
      </div>

      <div className="space-y-4 p-4 text-sm">
        <p className="text-gray-600 dark:text-gray-300">
          Layouts are saved in this browser only. Export a backup regularly; importing never overwrites or deletes anything, and never changes an approved version.
        </p>

        {health && !health.available && (
          <p className="flex gap-2 rounded-md bg-rose-50 p-3 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200" role="alert">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {health.unavailableReason}
          </p>
        )}

        {health && health.available && (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Storage summary">
              {[
                ["Saved versions", health.readableCount],
                ["Drafts", health.draftCount],
                ["Approved", health.approvedCount],
                ["Read via migration", health.migratedCount],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md border border-gray-200 p-3 dark:border-gray-700">
                  <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
                  <dd className="text-lg font-semibold">{value}</dd>
                </div>
              ))}
            </dl>

            <div>
              <div className="mb-1 flex justify-between text-xs text-gray-500 dark:text-gray-400">
                <span>Browser storage used (all of this site)</span>
                <span>
                  {formatChars(health.totalUsedChars)} of about {formatChars(health.assumedQuotaChars)} characters · layouts {formatChars(health.usedChars)}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-gray-100 dark:bg-gray-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(usagePct)} aria-label="Storage used">
                <div className={`h-full ${usagePct >= 80 ? "bg-amber-500" : "bg-[#7367f0]"}`} style={{ width: `${Math.min(100, usagePct)}%` }} />
              </div>
              {usagePct >= 80 && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Storage is over 80 % full. Export a backup and delete old drafts.</p>}
            </div>

            {health.readOnly && <p className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{health.readOnlyReason}</p>}

            {[health.indexProblem && `Layout list: ${health.indexProblem} It is rebuilt from the saved versions.`, health.lifecycleProblem, health.storeFormatProblem]
              .filter((x): x is string => !!x)
              .map((text) => (
                <p key={text} className="flex gap-2 rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {text}
                </p>
              ))}

            {health.unreadable.length + health.unsupported.length === 0 ? (
              <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={16} aria-hidden /> Every saved record can be read.
              </p>
            ) : (
              <div>
                <h3 className="mb-2 font-semibold text-amber-800 dark:text-amber-200">Records that cannot be opened (kept unchanged, included in backups)</h3>
                <ul className="space-y-2">
                  {[...health.unreadable, ...health.unsupported].map((e) => (
                    <li key={e.key} className="rounded-md border border-amber-200 p-3 dark:border-amber-500/30">
                      <div className="font-mono text-xs break-all">{e.key}</div>
                      <div className="mt-1">
                        <span className="font-medium">{e.state === "unsupported" ? "Newer schema: " : "Unreadable: "}</span>
                        {e.reason}
                      </div>
                      {e.issues.length > 0 && (
                        <ul className="mt-1 list-disc pl-5 text-xs text-gray-600 dark:text-gray-300">
                          {e.issues.slice(0, 5).map((i) => <li key={i}>{i}</li>)}
                          {e.issues.length > 5 && <li>… and {e.issues.length - 5} more</li>}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {health.premigrationBackups + health.damagedBackups > 0 && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Kept originals: {health.premigrationBackups} pre-migration backup(s), {health.damagedBackups} damaged marker backup(s).
              </p>
            )}
          </>
        )}

        {message && (
          <div className={`rounded-md p-3 ${message.kind === "ok" ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200" : "bg-rose-50 text-rose-900 dark:bg-rose-500/10 dark:text-rose-200"}`} role={message.kind === "error" ? "alert" : "status"}>
            {message.text}
            {message.details && message.details.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs">{message.details.slice(0, 5).map((d) => <li key={d}>{d}</li>)}</ul>
            )}
          </div>
        )}

        {preview && (
          <div className="rounded-md border border-gray-200 dark:border-gray-700" aria-label="Import preview">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
              <div className="font-semibold">
                Import preview · backup from {preview.exportedAt}
                <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
                  {preview.counts.new} new · {preview.counts.copy} as copies · {preview.counts.identical} identical · {preview.counts.invalid + preview.counts.unsupported} not importable
                  {preview.fileUnreadable > 0 && ` · ${preview.fileUnreadable} unreadable entries carried in the file`}
                </span>
              </div>
              <div className="flex gap-2">
                <button type="button" className={button} onClick={() => setPreview(null)} disabled={busy}>Cancel</button>
                <button type="button" className={primary} onClick={() => void onCommit()} disabled={busy || importable === 0}>
                  {busy && <Spinner size="xs" />} Import {importable} version{importable === 1 ? "" : "s"}
                </button>
              </div>
            </div>
            <div className="max-h-80 overflow-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Layout</th>
                    <th className="px-3 py-2 font-semibold">Version</th>
                    <th className="px-3 py-2 font-semibold">Action</th>
                    <th className="px-3 py-2 font-semibold">Why</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((item) => (
                    <tr key={item.index} className="border-t border-gray-100 align-top dark:border-gray-800">
                      <td className="px-3 py-2">{item.name ?? "—"}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{item.versionNo !== null ? `v${item.versionNo}` : "—"} {item.status ?? ""}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-medium">{ACTION_LABEL[item.action]}</td>
                      <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{item.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
