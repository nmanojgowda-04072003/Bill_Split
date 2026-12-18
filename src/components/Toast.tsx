import { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import IconButton from "./ui/IconButton";

const BAD = /couldn'?t|could not|can'?t|cannot|failed|invalid|expired|error|unable|denied|not allowed|not enabled|wrong|too (big|large)|no longer|already/i;

// Floating alert that appears over whatever you're looking at and dismisses itself.
export default function Toast({ message, onClose, ms = 5500 }: { message: string; onClose: () => void; ms?: number }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => close.current(), ms);
    return () => clearTimeout(t);
  }, [message, ms]);
  if (!message) return null;
  const bad = BAD.test(message);
  return <div className={"toast " + (bad ? "toast-bad" : "toast-good")} role={bad ? "alert" : "status"} aria-live="polite">
    {bad ? <AlertCircle /> : <CheckCircle2 />}
    <span>{message}</span>
    <IconButton onClick={onClose} label="Dismiss" className="toast-dismiss"><X size={16} /></IconButton>
    <i className="toast-timer" style={{ animationDuration: ms + "ms" }} />
  </div>;
}
