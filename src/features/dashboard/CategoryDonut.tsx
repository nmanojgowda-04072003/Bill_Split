import { useState } from "react";

export const DONUT_COLORS = ["#8b6cff", "#22c38e", "#ffb020", "#3ba7ff", "#ff5fa2", "#ff8a4c"];
export type CategorySlice = { name: string; value: number };

const R = 80, CIRC = 2 * Math.PI * R;

/** Ring chart with share bars. Tapping a segment or a row shows that category's amount in the middle. */
export default function CategoryDonut({ slices, total, format }: { slices: CategorySlice[]; total: string; format: (value: number) => string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const sum = slices.reduce((acc, slice) => acc + slice.value, 0) || 1;
  // whole percentages that always add up to 100
  const raw = slices.map(s => (s.value / sum) * 100);
  const percent = raw.map(v => Math.floor(v));
  let rem = 100 - percent.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, frac: v - percent[i] })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && rem > 0; k++, rem--) percent[order[k].i]++;

  const color = (i: number) => DONUT_COLORS[i % DONUT_COLORS.length];
  const active = slices.find(s => s.name === picked);
  const toggle = (name: string) => setPicked(current => (current === name ? null : name));
  // the gap has to make room for the two rounded ends
  const gap = slices.length > 1 ? Math.min(10, CIRC / slices.length * 0.12) : 0;
  let start = 0;

  return <div className="ring">
    <div className="ring-chart">
      <svg viewBox="0 0 200 200" role="img" aria-label="Spending by category">
        <circle className="ring-track" cx="100" cy="100" r={R} />
        <g transform="rotate(-90 100 100)">{slices.map((slice, i) => {
          const length = (slice.value / sum) * CIRC, offset = start;
          start += length;
          return <circle key={slice.name} cx="100" cy="100" r={R} stroke={color(i)} onClick={() => toggle(slice.name)}
            className={"ring-part" + (active ? (active.name === slice.name ? " on" : " off") : "")}
            strokeDasharray={`${Math.max(length - gap, 0.1)} ${CIRC}`} strokeDashoffset={-(offset + gap / 2)} />;
        })}</g>
      </svg>
      <div className="ring-center"><small>{active ? active.name : "Total"}</small><b>{active ? format(active.value) : total}</b></div>
    </div>
    <ul className="ring-legend">{slices.map((slice, i) => <li key={slice.name}>
      <button type="button" aria-pressed={picked === slice.name} onClick={() => toggle(slice.name)}>
        <span>{slice.name}</span><b>{format(slice.value)}</b><em>{percent[i]}%</em>
        <i><i style={{ width: `${raw[i]}%`, background: color(i) }} /></i>
      </button>
    </li>)}</ul>
  </div>;
}
