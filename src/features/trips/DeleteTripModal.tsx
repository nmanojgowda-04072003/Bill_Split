import { useState } from "react";
import type { FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import { supabase } from "../../lib/supabase";

// Every file of a trip lives under "<tripId>/" (receipts are nested one level deeper, per uploader).
async function listFiles(bucket: string, folder: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase!.storage.from(bucket).list(folder, { limit: 100, offset });
    if (error) throw error;
    for (const item of data) {
      const path = `${folder}/${item.name}`;
      if (item.id) paths.push(path);
      else paths.push(...await listFiles(bucket, path));
    }
    if (data.length < 100) return paths;
  }
}

export default function DeleteTripModal({ tripId, tripName, onClose, onDeleted }: { tripId: string; tripName: string; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  // capitals and extra spaces don't matter: phone keyboards add them on their own
  const simple = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  const matches = simple(typed) === simple(tripName);

  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!matches || busy || !supabase) return;
    setBusy(true); setError("");
    try {
      const args = { p_trip_id: tripId, p_confirm_name: tripName };
      // Check permission before touching any file, so a refused delete loses nothing.
      const check = await supabase.rpc("delete_trip", { ...args, p_dry_run: true });
      if (check.error) throw check.error;
      for (const bucket of ["trip-receipts", "trip-covers"]) {
        const paths = await listFiles(bucket, tripId);
        for (let i = 0; i < paths.length; i += 100) {
          const { error: removeError } = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100));
          if (removeError) throw removeError;
        }
      }
      const result = await supabase.rpc("delete_trip", args);
      if (result.error) throw result.error;
      onDeleted();
    } catch (cause) {
      setError(`The trip could not be deleted. ${(cause as { message?: string }).message ?? ""}`);
      setBusy(false);
    }
  }

  return <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section className="modal delete-trip-modal">
      <header><div><small>DELETE TRIP</small><h2>Delete “{tripName}”?</h2><p>This removes all expenses, repayments, receipts, photos, members and history for everyone. It cannot be undone.</p></div><button type="button" className="icon" disabled={busy} onClick={onClose} aria-label="Close"><X/></button></header>
      <form onSubmit={remove}>
        {error && <div className="notice">{error}</div>}
        <label>Type the trip name to confirm<input autoFocus value={typed} onChange={e => setTyped(e.target.value)} placeholder={tripName} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}/></label>
        <small className={matches ? "confirm-hint ok" : "confirm-hint"} aria-live="polite">{matches ? "Name matches. You can delete the trip now." : <>The button turns red when you type <b>{tripName.trim()}</b>.</>}</small>
        <button type="submit" className="primary full danger-button" disabled={!matches || busy}><Trash2 size={15}/> {busy ? "Deleting…" : "Delete trip forever"}</button>
      </form>
    </section>
  </div>;
}
