// Machine-type dropdown. A native <select> always lists every master type, so a
// chosen type can be changed directly (a datalist filters its suggestions by
// the current text, hiding the other types until the field is cleared).
import { LINE_BALANCING_DATASET } from "../../../static-data/line-balancing/index.ts";
import * as ui from "../../common/uiClasses.ts";

export default function MachineTypeSelect({ id, value, onChange, className = "", noneLabel = "None" }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  noneLabel?: string;
}) {
  const types = LINE_BALANCING_DATASET.machineTypes;
  // A code saved earlier that is not in master data stays selectable, so it is never silently dropped.
  const unknown = value !== "" && !types.some((m) => m.code === value);
  return (
    <select id={id} className={`${ui.input} ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{noneLabel}</option>
      {unknown && <option value={value}>{value} (not in master)</option>}
      {types.map((m) => <option key={m.code} value={m.code}>{m.code} — {m.name}</option>)}
    </select>
  );
}
