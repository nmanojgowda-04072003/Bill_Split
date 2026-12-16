import { useEffect, useRef } from "react";
import { supabase } from "./supabase";

// One WebSocket channel for the whole app. Screens load once when they open, and again only when
// the database says something changed, the connection was lost for a while, or Refresh is tapped.
export type LiveTable = "notifications" | "settlements" | "trip_members" | "expenses" | "trips";
const TABLES: LiveTable[] = ["notifications", "settlements", "trip_members", "expenses", "trips"];

type Listener = { tables: LiveTable[]; tripId?: string; run: () => unknown; timer?: ReturnType<typeof setTimeout> };
const listeners = new Set<Listener>();
let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
let channels = 0;

// several changes arriving together cause one reload
function schedule(listener: Listener) {
  clearTimeout(listener.timer);
  listener.timer = setTimeout(() => void listener.run(), 500);
}

function connect() {
  if (!supabase || channel) return;
  let joined = false;
  const next = supabase.channel("live-" + ++channels);
  for (const table of TABLES) {
    next.on("postgres_changes", { event: "*", schema: "public", table }, payload => {
      const row = payload.new as { id?: string; trip_id?: string };
      const trip = table === "trips" ? row?.id : row?.trip_id;
      listeners.forEach(l => { if (l.tables.includes(table) && (!l.tripId || !trip || trip === l.tripId)) schedule(l); });
    });
  }
  next.subscribe(status => {
    if (status !== "SUBSCRIBED") return;
    if (joined) listeners.forEach(schedule); // reconnected: catch up on what was missed
    joined = true;
  });
  channel = next;
}

function disconnect() {
  if (!supabase || !channel || listeners.size) return;
  void supabase.removeChannel(channel);
  channel = null;
}

// phones pause the connection in the background, so check once on return
let hiddenAt = 0;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 30000) listeners.forEach(schedule);
  });
}

export function refreshAll() {
  return Promise.allSettled([...listeners].map(async l => l.run()));
}

export function useLive(tables: LiveTable[], load: () => unknown, options: { tripId?: string; enabled?: boolean; onOpen?: boolean } = {}) {
  const { tripId, enabled = true, onOpen = true } = options;
  const latest = useRef(load);
  latest.current = load;
  const key = tables.join();
  useEffect(() => {
    if (!enabled) return;
    const listener: Listener = { tables: key.split(",") as LiveTable[], tripId, run: () => latest.current() };
    listeners.add(listener);
    connect();
    return () => { clearTimeout(listener.timer); listeners.delete(listener); disconnect(); };
  }, [key, tripId, enabled]);
  useEffect(() => { if (enabled && onOpen) void latest.current(); }, [tripId, enabled]);
}
