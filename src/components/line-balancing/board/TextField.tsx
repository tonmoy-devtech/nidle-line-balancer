import { useEffect, useState } from "react";

const FIELD_CLASS = "w-full rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7367f0]/30 dark:border-gray-600 dark:bg-[#111826]";

/**
 * Text field applied on Enter / blur (one undo step), Escape reverts. Stored
 * exactly as typed. `multiline`: Enter adds a line; Ctrl / Cmd + Enter or
 * leaving the field applies.
 */
export default function TextField({ id, label, value, onCommit, readOnly, listId, help, multiline = false }: {
  id: string;
  label: string;
  value: string;
  onCommit: (value: string) => void;
  readOnly: boolean;
  listId?: string;
  help?: string;
  multiline?: boolean;
}) {
  const [text, setText] = useState(value);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!pending) setText(value);
  }, [value, pending]);
  const commit = () => {
    setPending(false);
    if (text !== value) onCommit(text);
  };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">{label}</label>
      {readOnly ? (
        <p id={id} className={`font-mono ${multiline ? "whitespace-pre-wrap break-words" : "break-words"}`}>{value || "—"}</p>
      ) : multiline ? (
        <textarea
          id={id}
          value={text}
          rows={3}
          onChange={(e) => {
            setText(e.target.value);
            setPending(true);
          }}
          onBlur={() => pending && commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape" && pending) {
              e.stopPropagation();
              setPending(false);
              setText(value);
            }
          }}
          className={FIELD_CLASS}
        />
      ) : (
        <input
          id={id}
          list={listId}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPending(true);
          }}
          onBlur={() => pending && commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape" && pending) {
              e.stopPropagation();
              setPending(false);
              setText(value);
            }
          }}
          className={FIELD_CLASS}
        />
      )}
      {help && <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{help}</p>}
    </div>
  );
}
