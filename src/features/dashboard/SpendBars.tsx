import { useState } from "react";

/** One gradient bar per day. Tapping a bar shows its amount; the biggest day is picked by default. */
export default function SpendBars({ data, format }: { data: Array<{ date: string; amount: number }>; format: (value: number) => string }) {
  const [picked, setPicked] = useState<string | null>(null);
  if (!data.length) return <div className="bars-empty">Your daily spending will show up here.</div>;
  const peak = data.reduce((best, item) => (item.amount > best.amount ? item : best), data[0]);
  const active = data.find(item => item.date === picked) ?? peak;
  return <div className="bars">
    <div className="bars-head"><b>{format(active.amount)}</b><small>{active.date}{picked ? "" : " · highest day"}</small></div>
    <div className="bars-row">{data.map(item => <button type="button" key={item.date} className={item.date === active.date ? "bar on" : "bar"} onClick={() => setPicked(item.date)} aria-label={`${item.date}: ${format(item.amount)}`}>
      <span><i style={{ height: `${Math.max((item.amount / (peak.amount || 1)) * 100, 4)}%` }} /></span><small>{item.date}</small>
    </button>)}</div>
  </div>;
}
