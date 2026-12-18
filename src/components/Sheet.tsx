import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

// Shared accessible popup for pickers: a bottom sheet on phones and a centred card on larger screens.
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const titleId = useRef(`picker-title-${Math.random().toString(36).slice(2)}`);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    const focusables = () => [...(ref.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])'
    ) ?? [])].filter(el => el.getAttribute("aria-hidden") !== "true");
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key === "Tab") {
        const items = focusables();
        if (!items.length) { e.preventDefault(); ref.current?.focus(); return; }
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || !ref.current?.contains(document.activeElement))) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !ref.current?.contains(document.activeElement))) {
          e.preventDefault(); first.focus();
        }
        return;
      }
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const items = [...(ref.current?.querySelectorAll<HTMLElement>("[data-item]:not(:disabled)") ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLElement);
      items[(index + step + items.length) % items.length].focus();
    };

    const initial = ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0] ?? ref.current;
    initial?.focus();
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      before?.focus();
    };
  }, []);

  return createPortal(
    <div
      className="picker-backdrop"
      onPointerDown={e => { e.stopPropagation(); if (e.target === e.currentTarget) close.current(); }}
      onClick={e => e.stopPropagation()}
    >
      <div className="picker-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId.current} ref={ref} tabIndex={-1}>
        <div className="picker-head">
          <b id={titleId.current}>{title}</b>
          <button type="button" className="icon" onClick={() => close.current()} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}
