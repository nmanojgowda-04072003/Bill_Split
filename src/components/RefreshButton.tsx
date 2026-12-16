import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { refreshAll } from "../lib/live";

export default function RefreshButton() {
  const [busy, setBusy] = useState(false);
  async function refresh() {
    if (busy) return;
    setBusy(true);
    // spin long enough to be seen
    await Promise.all([refreshAll(), new Promise(done => setTimeout(done, 600))]);
    setBusy(false);
  }
  return <button type="button" className={"icon refresh-btn" + (busy ? " spinning" : "")} onClick={() => void refresh()} aria-busy={busy} aria-label="Refresh" title="Refresh"><RefreshCw size={18} /></button>;
}
