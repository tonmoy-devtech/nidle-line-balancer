import { useEffect, useId, useState } from "react";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { parseOperationSmv } from "../../../utils/line-balancing/fieldParsing.ts";
import { formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";

/**
 * Editable SMV of one OB operation (nidle-react OB table parity). Committed on
 * Enter or blur; Escape reverts. Invalid text is refused inline and kept;
 * a valid value is stored exactly as typed (never rounded).
 */
export default function SmvCell({ seq, smv }: { seq: number; smv: number }) {
  const { editable } = useLayoutEditor();
  const board = useBoard();
  const canonical = String(smv);
  const [text, setText] = useState(canonical);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errId = useId();
  useEffect(() => {
    if (!pending) setText(canonical);
  }, [canonical, pending]);

  if (!editable) return <span className="font-mono">{formatNumber(smv, 3)}</span>;

  const commit = () => {
    const r = parseOperationSmv(text);
    if (!r.ok) return setError(r.error);
    setError(null);
    setPending(false);
    if (r.value !== smv) board.perform({ kind: "setOperationSmv", seq, smv: r.value as number }, `Operation ${seq} SMV set to ${r.value}`);
  };
  return (
    <div>
      <input
        className={`w-16 rounded border px-1.5 py-0.5 font-mono text-xs dark:bg-[#111826] ${error ? "border-rose-400 dark:border-rose-500" : "border-gray-300 dark:border-gray-600"}`}
        value={text}
        inputMode="decimal"
        aria-label={`SMV of operation ${seq}`}
        aria-invalid={!!error}
        aria-describedby={error ? errId : undefined}
        onBlur={() => {
          if (pending) commit();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setPending(true);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            setPending(false);
            setText(canonical);
            setError(null);
          }
        }}
      />
      {error && <p id={errId} className="mt-0.5 max-w-[12rem] text-[11px] text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
    </div>
  );
}
