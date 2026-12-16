import { useEffect, useState } from "react";
import { Download } from "lucide-react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// Chrome fires this once, often before any screen is shown, so capture it as soon as this module loads.
let saved: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); saved = e as InstallEvent; listeners.forEach(f => f()); });
window.addEventListener("appinstalled", () => { saved = null; listeners.forEach(f => f()); });

// Shown only when the browser says the app can really be installed (not as a shortcut).
export default function InstallApp({ className = "secondary-action" }: { className?: string }) {
  const [, refresh] = useState(0);
  useEffect(() => { const f = () => refresh(n => n + 1); listeners.add(f); f(); return () => { listeners.delete(f); }; }, []);
  if (!saved) return null;
  return <button type="button" className={className} onClick={async () => { const event = saved; saved = null; await event?.prompt(); await event?.userChoice; listeners.forEach(f => f()); }}>
    <Download size={18} /> Install app
  </button>;
}
