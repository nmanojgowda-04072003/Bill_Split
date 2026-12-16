import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

export const DONUT_COLORS = ["#8c7df7", "#52c48f", "#e9b45f", "#6aa8e8", "#e07a9a", "#9aa0b5"];
export type CategorySlice = { name: string; value: number };

export default function CategoryDonut({ slices, total, format }: { slices: CategorySlice[]; total: string; format: (value: number) => string }) {
  const sum = slices.reduce((acc, slice) => acc + slice.value, 0) || 1;
  const raw = slices.map(s => (s.value / sum) * 100);
  const floored = raw.map(v => Math.floor(v));
  let rem = 100 - floored.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, frac: v - floored[i] })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && rem > 0; k++, rem--) floored[order[k].i]++;
  return <div className="donut">
    <div className="donut-chart">
      <ResponsiveContainer width="100%" height={180}>
        <PieChart><Pie data={slices} dataKey="value" nameKey="name" innerRadius={54} outerRadius={80} paddingAngle={2} stroke="none" isAnimationActive={false}>{slices.map((slice, index) => <Cell key={slice.name} fill={DONUT_COLORS[index % DONUT_COLORS.length]} />)}</Pie><Tooltip formatter={value => format(Number(value))} /></PieChart>
      </ResponsiveContainer>
      <div className="donut-total"><small>Total</small><b>{total}</b></div>
    </div>
    <ul className="donut-legend">{slices.map((slice, index) => <li key={slice.name}><i style={{ background: DONUT_COLORS[index % DONUT_COLORS.length] }} /><span>{slice.name}</span><b>{floored[index]}%</b></li>)}</ul>
  </div>;
}
