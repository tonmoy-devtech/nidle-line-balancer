// Storage self-test (Phase 4b, decision D5): runs the real save / load /
// approve / backup / quota path on this browser's localStorage, under a
// separate key prefix that is removed afterwards.
import { useState } from "react";
import { Tag } from "primereact/tag";
import { CheckCircle2, Database, Loader2, XCircle } from "lucide-react";
import { browserStore } from "../../services/line-balancing/storage/keyValueStore.ts";
import { runStorageSelfTest, SELF_TEST_PREFIX, type SelfTestStep } from "../../services/line-balancing/storage/storageSelfTest.ts";

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export default function StorageSelfTestPanel() {
  const [steps, setSteps] = useState<SelfTestStep[]>([]);
  const [state, setState] = useState<"idle" | "running" | "done">("idle");

  const run = async () => {
    setSteps([]);
    setState("running");
    await nextFrame();
    const store = browserStore();
    if (!store) {
      setSteps([{ name: "Open browser storage", pass: false, detail: "localStorage is not available in this browser (site data blocked or a private mode)." }]);
      setState("done");
      return;
    }
    await runStorageSelfTest(store, {
      onStep: async (step) => {
        setSteps((s) => [...s, step]);
        await nextFrame();
      },
    });
    setState("done");
  };

  const allPass = state === "done" && steps.length > 0 && steps.every((s) => s.pass);

  return (
    <section className="mt-6 rounded-lg bg-white p-5 shadow-sm dark:bg-[#1a2232]" aria-labelledby="storage-self-test">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="storage-self-test" className="flex items-center gap-2 font-semibold">
          <Database size={18} aria-hidden /> Layout storage self-test (this browser)
        </h2>
        <div className="flex items-center gap-2">
          {state === "done" && <Tag value={allPass ? "All storage checks passed" : "A storage check failed"} severity={allPass ? "success" : "danger"} />}
          <button
            type="button"
            onClick={() => void run()}
            disabled={state === "running"}
            className="inline-flex items-center gap-2 rounded-md bg-[#7367f0] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#665be0] disabled:opacity-50"
          >
            {state === "running" && <Loader2 size={14} className="animate-spin" aria-hidden />}
            {state === "running" ? "Running…" : "Run storage self-test"}
          </button>
        </div>
      </div>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">
        Saves, reloads and re-evaluates the AI Suggest layouts of all 5 simulated styles, then checks duplicate saves, tab conflicts, approval
        immutability, corrupt records, backup round trip, the schema v1 → v2 migration and a full-storage error, using real browser storage under the prefix{" "}
        <code className="font-mono text-xs">{SELF_TEST_PREFIX}</code>. Your own layouts are never touched. Takes a few seconds.
      </p>
      {steps.length > 0 && (
        <ol className="divide-y divide-gray-100 text-sm dark:divide-gray-800" aria-label="Self-test results">
          {steps.map((s) => (
            <li key={s.name} className="flex gap-3 py-2">
              {s.pass
                ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" aria-label="passed" />
                : <XCircle size={16} className="mt-0.5 shrink-0 text-rose-500" aria-label="failed" />}
              <div>
                <div className="font-medium">{s.name}</div>
                <div className="text-gray-600 dark:text-gray-300">{s.detail}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
