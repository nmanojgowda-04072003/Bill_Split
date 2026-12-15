import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

type Event = { id: string; event_type: string; actor_id: string | null; metadata: Record<string, unknown> | null; created_at: string };

const VERBS: Record<string, string> = {
  "expense.created": "added an expense",
  "expense.edited": "edited an expense",
  "expense.reversed": "reversed an expense",
  "settlement.recorded": "recorded a repayment",
  "settlement.confirmed": "confirmed a repayment",
  "settlement.rejected": "rejected a repayment",
  "member.invited": "invited someone",
  "member.joined": "joined the trip",
  "member.request_submitted": "asked to join",
  "member.request_approved": "approved a join request",
  "member.request_rejected": "rejected a join request",
  "member.removed": "removed a member",
  "member.admin_permissions_updated": "updated admin permissions",
  "member.admin_revoked": "revoked admin access",
  "ledger.locked": "locked the ledger",
  "ledger.unlocked": "unlocked the ledger",
  "trip.status_changed": "changed the trip status",
  "trip.completed": "completed the trip",
  "trip.archived": "archived the trip"
};

export default function ActivityFeed({ tripId, nameOf, format }: { tripId: string; nameOf: (id: string) => string; format: (minor: number) => string }) {
  const [events, setEvents] = useState<Event[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.from("activity_events").select("id,event_type,actor_id,metadata,created_at")
      .eq("trip_id", tripId).order("created_at", { ascending: false }).limit(60)
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err) setError(true); else setEvents((data ?? []) as Event[]);
      });
    return () => { alive = false; };
  }, [tripId]);

  const detail = (e: Event) => {
    const m = e.metadata ?? {};
    const parts: string[] = [];
    if (typeof m.amount_minor === "number" || typeof m.amount_minor === "string") parts.push(format(Number(m.amount_minor)));
    if (typeof m.status === "string") parts.push(m.status);
    return parts.join(" · ");
  };

  return <section className="panel activity-panel">
    <div className="panel-head"><div><h2>Activity</h2><p>Everything that changed in this trip, newest first.</p></div></div>
    {error ? <div className="empty"><p>Activity could not be loaded.</p></div>
      : events === null ? <div className="empty"><p>Loading activity…</p></div>
      : events.length === 0 ? <div className="empty"><h3>No activity yet</h3><p>Changes to expenses, repayments and members will show up here.</p></div>
      : <ol className="activity-list">{events.map(e => <li key={e.id}>
          <span className="activity-dot" aria-hidden="true" />
          <div>
            <p><b>{e.actor_id ? nameOf(e.actor_id) : "System"}</b> {VERBS[e.event_type] ?? e.event_type.replace(/[._]/g, " ")}{detail(e) && <span className="activity-detail"> · {detail(e)}</span>}</p>
            <time dateTime={e.created_at}>{new Date(e.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</time>
          </div>
        </li>)}</ol>}
  </section>;
}
