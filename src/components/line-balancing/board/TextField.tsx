import { useEffect, useState } from "react";

/** Text field applied on Enter / blur (one undo step), Escape reverts. Stored exactly as typed. */
export default function TextField({ id, label, value, onCommit, readOnly, listId, help }: {
  id: string;
  label: string;
  value: string;
  onCommit: (value: string) => void;
  readOnly: boolean;
  listId?: string;
  help?: string;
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
        <p id={id} className="font-mono">{value || "—"}</p>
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
          className="w-full rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7367f0]/30 dark:border-gray-600 dark:bg-[#111826]"
        />
      )}
      {help && <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{help}</p>}
    </div>
  );
}
