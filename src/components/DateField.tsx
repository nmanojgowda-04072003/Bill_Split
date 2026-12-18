import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import Sheet from "./Sheet";
import Button from "./ui/Button";
import { addMonths, fromKey, monthGrid, toKey } from "./dates";

// Drop-in replacement for <input type="date">: value is yyyy-mm-dd, onChange(e.target.value).
export default function DateField({ value, onChange, required, min, title = "Pick a date" }: {
  value: string; onChange: (e: { target: { value: string } }) => void; required?: boolean; min?: string; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date());
  const selected = fromKey(value);
  const today = toKey(new Date());
  const pick = (key: string) => { onChange({ target: { value: key } }); setOpen(false); };
  return <span className="ds-select">
    <Button className="ds-trigger" variant="ghost" aria-haspopup="dialog" aria-expanded={open} aria-label={title} onClick={() => { setMonth(selected ?? fromKey(min ?? "") ?? new Date()); setOpen(true); }}>
      <span className={selected ? "" : "ds-placeholder"}>{selected ? selected.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Select date"}</span><CalendarDays size={18} />
    </Button>
    {required && <input className="ds-required" tabIndex={-1} aria-hidden="true" required value={value} onChange={() => {}} />}
    {open && <Sheet title={title} onClose={() => setOpen(false)}>
      <div className="cal-nav">
        <button type="button" onClick={() => setMonth(addMonths(month, -12))} aria-label="Previous year"><ChevronsLeft size={18} /></button>
        <button type="button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={18} /></button>
        <b>{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b>
        <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight size={18} /></button>
        <button type="button" onClick={() => setMonth(addMonths(month, 12))} aria-label="Next year"><ChevronsRight size={18} /></button>
      </div>
      <div className="cal-grid">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map(d => <small key={d}>{d}</small>)}
        {monthGrid(month).map(d => {
          const key = toKey(d);
          return <button type="button" key={key} data-item data-autofocus={key === (value || today) || undefined} disabled={Boolean(min && key < min)}
            aria-label={d.toDateString()} aria-pressed={key === value}
            className={["cal-day", d.getMonth() !== month.getMonth() && "out", key === today && "today", key === value && "selected"].filter(Boolean).join(" ")}
            onClick={() => pick(key)}>{d.getDate()}</button>;
        })}
      </div>
      <Button type="button" className="secondary-action full" disabled={Boolean(min && today < min)} onClick={() => pick(today)}>Today</Button>
    </Sheet>}
  </span>;
}
