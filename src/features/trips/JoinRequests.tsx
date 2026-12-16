import { useCallback, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useLive } from "../../lib/live";
import { keep } from "../../lib/cache";

type Request = { trip_id: string; user_id: string; profiles?: { full_name?: string | null; email?: string | null } | null; trips?: { name: string } | null };

// People waiting to join. The database only returns rows to someone allowed to approve them.
// Updates by itself when someone asks to join.
export default function JoinRequests({ tripId, onCount, onReviewed }: { tripId?: string; onCount?: (count: number) => void; onReviewed?: () => void }) {
  const [requests, setRequests] = useState<Request[]>([]), [busy, setBusy] = useState(""), [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    let query = supabase.from("trip_members").select("trip_id,user_id,profiles(full_name,email),trips(name)").eq("status", "pending");
    if (tripId) query = query.eq("trip_id", tripId);
    const { data, error: loadError } = await query;
    if (loadError) return;
    setRequests(keep((data ?? []) as unknown as Request[]));
    onCount?.(data?.length ?? 0);
  }, [tripId, onCount]);

  useLive(["trip_members"], load, { tripId });

  async function review(request: Request, approve: boolean) {
    if (!supabase) return;
    setBusy(request.trip_id + request.user_id); setError("");
    const { error: reviewError } = await supabase.rpc("review_trip_join_request", { p_trip_id: request.trip_id, p_user_id: request.user_id, p_approve: approve });
    if (reviewError) setError(`Could not ${approve ? "approve" : "reject"} this request. ${reviewError.message}`);
    await load();
    setBusy("");
    if (!reviewError) onReviewed?.();
  }

  if (!requests.length) return null;
  return <div className="pending-requests join-requests">
    <b>Waiting for your approval ({requests.length})</b>
    {error && <div className="notice">{error}</div>}
    {requests.map(r => { const key = r.trip_id + r.user_id; return <div className="pending-request" key={key}>
      <span>{r.profiles?.full_name || r.profiles?.email || "New member"}{!tripId && r.trips?.name ? ` wants to join ${r.trips.name}` : ""}</span>
      <button type="button" disabled={busy === key} onClick={() => void review(r, true)}>Approve</button>
      <button type="button" disabled={busy === key} onClick={() => void review(r, false)}>Reject</button>
    </div>; })}
  </div>;
}
