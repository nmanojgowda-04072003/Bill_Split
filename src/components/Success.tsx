import { useEffect, useRef } from "react";

export type SuccessInfo = { title: string; message: string; rows?: Array<{ label: string; value: string }> };

const COLORS = ["#7c6bff", "#ff6fae", "#3ddc97", "#ffc04d", "#4cc3ff"];
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37) % 100, delay: (i % 7) * 0.06, turn: (i * 83) % 360, color: COLORS[i % COLORS.length]
}));

// Celebration shown after something worked: animated tick, confetti and a plain summary.
export default function Success({ info, onClose }: { info: SuccessInfo | null; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!info) return;
    navigator.vibrate?.(40);
    // Leave it up longer when there is a list to read.
    const t = setTimeout(() => close.current(), info.rows?.length ? 6000 : 3200);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", key);
    return () => { clearTimeout(t); window.removeEventListener("keydown", key); };
  }, [info]);
  if (!info) return null;
  return <div className="success-backdrop" onClick={onClose}>
    <div className="confetti" aria-hidden="true">{CONFETTI.map((c, i) => <i key={i} style={{ left: c.left + "%", background: c.color, animationDelay: c.delay + "s", rotate: c.turn + "deg" }} />)}</div>
    <div className="success-card" role="alertdialog" aria-live="assertive" onClick={e => e.stopPropagation()}>
      <svg className="success-tick" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="32" /><path d="M21 37l10 10 21-22" /></svg>
      <h2>{info.title}</h2>
      <p>{info.message}</p>
      {info.rows && info.rows.length > 0 && <ul>{info.rows.map(r => <li key={r.label}><span>{r.label}</span><b>{r.value}</b></li>)}</ul>}
      <button className="primary full" onClick={onClose}>Done</button>
    </div>
  </div>;
}
