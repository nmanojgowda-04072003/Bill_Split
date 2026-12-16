import { useRef, useState } from "react";
import { Check } from "lucide-react";
import Select from "../../components/Select";
import DateField from "../../components/DateField";
import { saveExpense } from "../trips/saveExpense";
import type { Place } from "../../lib/location";
import type { ChatMember } from "./parseExpense";

export type CardDraft = { title: string; amount: string; category: string; date: string; paidBy: string; participants: string[]; file?: File | null; place?: Place | null };

const CATEGORIES = ["food", "transport", "stay", "activities", "shopping", "other"];

// What the assistant understood, for the person to check. Nothing is saved until the button is tapped.
export default function ExpenseCard({ tripId, userId, currency, members, initial, locked, onSaved, onEdit }: {
  tripId: string; userId: string; currency: string; members: ChatMember[]; initial: CardDraft; locked: boolean;
  onSaved: (summary: string) => void; onEdit: (draft: CardDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [state, setState] = useState<"editing" | "saving" | "saved">("editing");
  const [error, setError] = useState("");
  // the same key on a retry means the server can never record it twice
  const key = useRef(crypto.randomUUID());
  const set = (change: Partial<CardDraft>) => setDraft(d => ({ ...d, ...change }));
  const money = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 100);
  const nameOf = (id: string) => id === userId ? "You" : members.find(m => m.id === id)?.name ?? "Member";

  const total = Math.round(Number(draft.amount) * 100) || 0;
  const chosen = members.map(m => m.id).filter(id => draft.participants.includes(id));
  const shareOf = (id: string) => { const i = chosen.indexOf(id); return i < 0 ? 0 : Math.floor(total / chosen.length) + (i < total % chosen.length ? 1 : 0); };
  const ready = total > 0 && draft.title.trim() !== "" && chosen.length > 0 && !locked;
  const done = state === "saved", busy = state !== "editing";

  async function add() {
    if (!ready || busy) return;
    setState("saving"); setError("");
    const result = await saveExpense({
      tripId, userId, file: draft.file, place: draft.place,
      body: {
        title: draft.title.trim(), amountMinor: total, expenseDate: new Date(draft.date + "T12:00:00").toISOString(),
        paidBy: draft.paidBy, category: draft.category, splitMethod: "equal", splits: chosen.map(id => ({ userId: id })), idempotencyKey: key.current
      }
    });
    if (!result.ok) { setError(result.message ?? "Could not save."); setState("editing"); return; }
    setState("saved");
    onSaved(`Added ${draft.title.trim()}, ${money(total)}, split between ${chosen.length} ${chosen.length === 1 ? "person" : "people"}.`);
  }

  return <div className={"expense-card" + (done ? " done" : "")}>
    <fieldset disabled={busy}>
      <label className="ec-amount">Amount ({currency})<input inputMode="decimal" placeholder="0" value={draft.amount} onChange={e => set({ amount: e.target.value.replace(/[^\d.]/g, "") })} /></label>
      <label>What for<input value={draft.title} maxLength={120} onChange={e => set({ title: e.target.value })} /></label>
      <div className="ec-row">
        <label>Category<Select title="Category" disabled={busy} value={draft.category} onChange={e => set({ category: e.target.value })}>{CATEGORIES.map(c => <option key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>)}</Select></label>
        <label>Date<DateField value={draft.date} onChange={e => set({ date: e.target.value })} /></label>
      </div>
      <label>Paid by<Select title="Who paid?" disabled={busy} value={draft.paidBy} onChange={e => set({ paidBy: e.target.value })}>{members.map(m => <option key={m.id} value={m.id}>{nameOf(m.id)}</option>)}</Select></label>
      <b className="ec-head">Split between <span>{chosen.length} of {members.length}</span></b>
      <div className="ec-members">{members.map(m => <label className="ec-member" key={m.id}>
        <input type="checkbox" checked={draft.participants.includes(m.id)} onChange={e => set({ participants: e.target.checked ? [...draft.participants, m.id] : draft.participants.filter(id => id !== m.id) })} />
        <span>{nameOf(m.id)}</span><em>{chosen.includes(m.id) && total > 0 ? money(shareOf(m.id)) : "—"}</em>
      </label>)}</div>
    </fieldset>
    {draft.file && <small className="ec-note">Receipt attached: {draft.file.name}</small>}
    {locked && <div className="notice">This trip is locked, so expenses can't be added.</div>}
    {error && <div className="notice err">{error}</div>}
    {done ? <div className="ec-done"><Check size={18} /> Added to the trip</div> : <>
      <button type="button" className="primary full" disabled={!ready || busy} onClick={() => void add()}>{state === "saving" ? "Adding…" : total > 0 ? `Add ${money(total)}` : "Add expense"}</button>
      <button type="button" className="text-button" disabled={busy} onClick={() => onEdit(draft)}>More split options</button>
    </>}
  </div>;
}
