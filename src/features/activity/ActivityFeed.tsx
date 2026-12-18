import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { useLive } from "../../lib/live";
import { keep } from "../../lib/cache";
import Skeleton from "../../components/Skeleton";
import Card from "../../components/ui/Card";
import SectionHeader from "../../components/ui/SectionHeader";
import EmptyState from "../../components/ui/EmptyState";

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

  async function load() {
    if (!supabase) return;
    const { data, error: err } = await supabase.from("activity_events").select("id,event_type,actor_id,metadata,created_at")
      .eq("trip_id", tripId).order("created_at", { ascending: false }).limit(60);
    setError(Boolean(err));
    if (!err) setEvents(keep<Event[] | null>((data ?? []) as Event[]));
  }
  useLive(["expenses", "settlements", "trip_members", "trips"], load, { tripId });

  const detail = (e: Event) => {
    const m = e.metadata ?? {};
    const parts: string[] = [];
    if (typeof m.amount_minor === "number" || typeof m.amount_minor === "string") parts.push(format(Number(m.amount_minor)));
    if (typeof m.status === "string") parts.push(m.status);
    return parts.join(" · ");
  };

  return <Card as="section" padding="md" className="panel activity-panel">
    <SectionHeader title="Activity" description="Everything that changed in this trip, newest first." />
    {error ? <EmptyState title="Activity could not be loaded" description="Check your connection and try again." />
      : events === null ? <Skeleton label="Loading activity" />
      : events.length === 0 ? <EmptyState title="No activity yet" description="Changes to expenses, repayments and members will show up here." />
      : <ol className="activity-list">{events.map(e => <li key={e.id}>
          <span className="activity-dot" aria-hidden="true" />
          <div>
            <p><b>{e.actor_id ? nameOf(e.actor_id) : "System"}</b> {VERBS[e.event_type] ?? e.event_type.replace(/[._]/g, " ")}{detail(e) && <span className="activity-detail"> · {detail(e)}</span>}</p>
            <time dateTime={e.created_at}>{new Date(e.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</time>
          </div>
        </li>)}</ol>}
  </Card>;
}
