import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

// Shared popup for pickers: a bottom sheet on phones, a centred card on larger screens. It can't overflow the screen.
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? ref.current)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); return; }
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const items = [...(ref.current?.querySelectorAll<HTMLElement>("[data-item]:not(:disabled)") ?? [])];
      if (!items.length) return;
      e.preventDefault();
      items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length].focus();
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); before?.focus(); };
  }, []);
  // Portal to <body> so the popup is never clipped by a modal, and clicks inside don't activate a wrapping <label>.
  return createPortal(
    <div className="picker-backdrop" onMouseDown={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }} onClick={e => e.stopPropagation()}>
      <div className="picker-sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <div className="picker-head"><b>{title}</b><button type="button" className="icon" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>, document.body);
}
