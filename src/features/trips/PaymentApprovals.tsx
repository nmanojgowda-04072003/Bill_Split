import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useLive } from "../../lib/live";
import { keep } from "../../lib/cache";

type Person = { full_name?: string | null; email?: string | null } | null;
type Payment = { id: string; payer_id: string; recipient_id: string; amount_minor: number; currency: string; trips?: { name: string } | null; payer?: Person; recipient?: Person };

const nameOf = (person?: Person) => person?.full_name || person?.email || "A member";
const money = (minor: number, code: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: code }).format(minor / 100);

// Repayments waiting for an answer: confirm the ones sent to you, and see the ones you sent.
// Updates by itself when a payment is recorded or answered.
export default function PaymentApprovals({ userId, tripId, version, onChanged }: { userId: string; tripId?: string; version?: unknown; onChanged?: () => void }) {
  const [payments, setPayments] = useState<Payment[]>([]), [busy, setBusy] = useState(""), [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    let query = supabase.from("settlements")
      .select("id,payer_id,recipient_id,amount_minor,currency,trips(name),payer:profiles!settlements_payer_id_fkey(full_name,email),recipient:profiles!settlements_recipient_id_fkey(full_name,email)")
      .eq("status", "pending").or(`payer_id.eq.${userId},recipient_id.eq.${userId}`);
    if (tripId) query = query.eq("trip_id", tripId);
    const { data, error: loadError } = await query;
    if (!loadError) setPayments(keep((data ?? []) as unknown as Payment[]));
  }, [userId, tripId]);

  useLive(["settlements"], load, { tripId });
  // check again when the trip's pending payments change
  const seenVersion = useRef(version);
  useEffect(() => { if (seenVersion.current === version) return; seenVersion.current = version; void load(); }, [load, version]);

  async function respond(id: string, accept: boolean) {
    if (!supabase) return;
    setBusy(id); setError("");
    const { error: respondError } = await supabase.rpc("respond_to_settlement", { p_settlement_id: id, p_accept: accept });
    if (respondError) setError(`Could not ${accept ? "confirm" : "reject"} this payment. ${respondError.message}`);
    await load();
    setBusy("");
    if (!respondError) onChanged?.();
  }

  if (!payments.length) return null;
  const toConfirm = payments.filter(p => p.recipient_id === userId), sent = payments.filter(p => p.payer_id === userId);
  return <div className="approvals">
    {error && <div className="notice">{error}</div>}
    {toConfirm.map(p => <article className="approval" key={p.id}>
      <div><b>{nameOf(p.payer)} says they paid you {money(Number(p.amount_minor), p.currency)}</b><small>{!tripId && p.trips?.name ? `${p.trips.name} · ` : ""}Confirm only if you got the money.</small></div>
      <div className="approval-actions">
        <button type="button" className="approve" disabled={busy === p.id} onClick={() => void respond(p.id, true)}>Yes, I got it</button>
        <button type="button" disabled={busy === p.id} onClick={() => void respond(p.id, false)}>No</button>
      </div>
    </article>)}
    {sent.map(p => <article className="approval waiting" key={p.id}>
      <div><b>{money(Number(p.amount_minor), p.currency)} sent to {nameOf(p.recipient)}</b><small>{!tripId && p.trips?.name ? `${p.trips.name} · ` : ""}Waiting for them to confirm.</small></div>
    </article>)}
  </div>;
}
