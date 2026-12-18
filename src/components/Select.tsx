import { Children, isValidElement, useState } from "react";
import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import Sheet from "./Sheet";
import Button from "./ui/Button";

// Drop-in replacement for <select>: same <option> children and onChange(e.target.value).
export default function Select({ value, onChange, children, required, disabled, title = "Choose one" }: {
  value: string; onChange: (e: { target: { value: string } }) => void; children: ReactNode; required?: boolean; disabled?: boolean; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const options = Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode }>(child)) return [];
    const label = Children.toArray(child.props.children).join("");
    return [{ value: String(child.props.value ?? label), label }];
  });
  const current = options.find(o => o.value === value) ?? options[0];
  return <span className="ds-select">
    <Button className="ds-trigger" variant="ghost" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={title} onClick={() => setOpen(true)}>
      <span>{current?.label ?? ""}</span><ChevronDown size={18} />
    </Button>
    {required && <input className="ds-required" tabIndex={-1} aria-hidden="true" required value={value} onChange={() => {}} />}
    {open && <Sheet title={title} onClose={() => setOpen(false)}>
      <div className="picker-list" role="listbox">
        {options.map(o => <Button type="button" role="option" aria-selected={o.value === value} data-item data-autofocus={o.value === current?.value || undefined} key={o.value} variant="ghost"
          className={"picker-option" + (o.value === value ? " selected" : "")}
          onClick={() => { onChange({ target: { value: o.value } }); setOpen(false); }}>
          <span>{o.label}</span>{o.value === value && <Check size={18} />}
        </Button>)}
      </div>
    </Sheet>}
  </span>;
}
