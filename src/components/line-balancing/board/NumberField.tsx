import { useEffect, useId, useState, type ReactNode } from "react";
import type { Parsed } from "../../../utils/line-balancing/fieldParsing.ts";

const shown = (v: number | null) => (v === null ? "" : String(v));

/**
 * Typed numeric field (phase-4d-3-plan §4, E1): keeps the typed text, applies
 * only on Enter / blur and only a storable value; Escape reverts; a pending
 * typed value is never overwritten by a document change. Read-only renders text.
 */
export default function NumberField({
  id,
  label,
  unit,
  value,
  parse,
  onCommit,
  readOnly,
  help,
  note,
  warn,
}: {
  id: string;
  label: string;
  unit?: string;
  value: number | null;
  parse: (text: string) => Parsed;
  onCommit: (value: number | null) => void;
  readOnly: boolean;
  help?: ReactNode;
  /** Engine finding about this value (shown under the field). */
  note?: ReactNode;
  /** Non-blocking warning for the CURRENT typed text (updates while typing; never blocks a commit). */
  warn?: (text: string) => string | null;
}) {
  const [text, setText] = useState(shown(value));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const descId = useId();
  const warning = !error && warn ? warn(text) : null;
  useEffect(() => {
    if (!pending) setText(shown(value));
  }, [value, pending]);

  const commit = () => {
    const r = parse(text);
    if (!r.ok) return setError(r.error);
    setError(null);
    setPending(false);
    if (r.value !== value) onCommit(r.value);
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
        {label} {unit && <span className="font-normal text-gray-400">({unit})</span>}
      </label>
      {readOnly ? (
        <p id={id} className="font-mono">{value === null ? "—" : String(value)}</p>
      ) : (
        <input
          id={id}
          inputMode="decimal"
          value={text}
          aria-invalid={!!error}
          aria-describedby={descId}
          onChange={(e) => {
            setText(e.target.value);
            setPending(true);
            setError(null);
          }}
          onBlur={() => pending && commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape" && pending) {
              e.stopPropagation();
              setPending(false);
              setError(null);
              setText(shown(value));
            }
          }}
          className={`w-full rounded-md border bg-white px-3 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#7367f0]/30 dark:bg-[#111826] ${error ? "border-rose-400 dark:border-rose-500" : "border-gray-300 dark:border-gray-600"}`}
        />
      )}
      <div id={descId} className="mt-1 space-y-0.5 text-[11px]">
        {error && <p className="text-rose-700 dark:text-rose-300" role="alert">{error} Nothing was changed.</p>}
        {warning && <p className="text-amber-700 dark:text-amber-300" role="status">{warning}</p>}
        {!error && help && <p className="text-gray-500 dark:text-gray-400">{help}</p>}
        {note}
      </div>
    </div>
  );
}
