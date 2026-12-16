import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "..", "supabase", "migrations");
const files = readdirSync(dir).filter(f => f.endsWith(".sql")).sort();
const read = (name: string) => readFileSync(join(dir, files.find(f => f.includes(name))!), "utf8");

describe("supabase migrations", () => {
  it("have unique, ordered version prefixes", () => {
    const versions = files.map(f => f.split("_")[0]);
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.every(v => /^\d{12}$/.test(v))).toBe(true);
  });
  it("let a trip creator read their own trip (INSERT ... RETURNING runs before the membership trigger)", () => {
    const sql = read("trip_creator_can_read_own_trip");
    expect(sql).toMatch(/on public\.trips\s+for select to authenticated using \(created_by = auth\.uid\(\)\)/);
  });
  it("backfill profiles idempotently so trips.created_by FK cannot fail", () => {
    const sql = read("backfill_missing_profiles");
    expect(sql).toMatch(/insert into public\.profiles/);
    expect(sql).toMatch(/not exists \(select 1 from public\.profiles/);
  });
  it("create profiles for new signups via trigger", () => {
    expect(read("initial_schema")).toMatch(/create trigger on_auth_user_created after insert on auth\.users/);
  });
  it("open join links only create PENDING requests and are reachable only via RPC", () => {
    const sql = read("open_join_links");
    expect(sql).toMatch(/alter table public\.trip_join_links enable row level security/);
    expect(sql).not.toMatch(/create policy/);
    expect(sql).toMatch(/'member','pending'/);
    expect(sql).not.toMatch(/'member','active'/);
    expect(sql).toMatch(/l\.revoked_at is null and l\.expires_at>now\(\)/);
  });
  it("avatars: owner-only writes inside their own folder", () => {
    const sql = read("profile_avatars");
    expect(sql.match(/storage\.foldername\(name\)\)\[1\]=auth\.uid\(\)::text/g)?.length).toBe(3);
    expect(sql).toMatch(/file_size_limit/);
  });
  it("expense locations: members can read, only the expense creator can add", () => {
    const sql = read("expense_locations");
    expect(sql).toMatch(/enable row level security/);
    expect(sql).toMatch(/for select to authenticated using \(public\.is_active_trip_member\(trip_id\)\)/);
    expect(sql).toMatch(/e\.created_by=auth\.uid\(\)/);
    expect(sql).not.toMatch(/for (update|delete)/);
  });
});

describe("delete_trip", () => {
  const sql = read("delete_trip");
  it("is limited to the trip creator and needs the trip name", () => {
    expect(sql).toMatch(/v_trip\.created_by<>auth\.uid\(\)/);
    expect(sql).toMatch(/TRIP_NAME_DOES_NOT_MATCH/);
  });
  it("removes rows that do not cascade before removing the trip", () => {
    const order = ["expense_revisions", "expenses", "settlements", "activity_events", "trips"].map(t => sql.indexOf(`delete from public.${t} `));
    expect(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]))).toBe(true);
  });
});

describe("repayments in balances", () => {
  it("raise the payer's net and lower the receiver's", () => {
    expect(read("fix_repayment_direction")).toMatch(/\+ coalesce\(ps\.amount,0\) - coalesce\(rs\.amount,0\) as net_minor/);
  });
});

describe("removing a member", () => {
  it("is refused while they still have money outstanding", () => {
    expect(read("keep_members_until_settled")).toMatch(/MEMBER_HAS_UNSETTLED_BALANCE/);
  });
});

describe("live updates", () => {
  it("publishes the tables the app listens to", () => {
    const sql = read("live_updates");
    for (const table of ["notifications", "settlements", "trip_members", "expenses", "trips"]) expect(sql).toContain(`'${table}'`);
  });
});

describe("receiver marking a payment", () => {
  it("only lets the caller be the receiver and checks the balance", () => {
    const sql = read("receiver_marks_paid");
    expect(sql).toMatch(/select p_trip_id,p_payer_id,auth\.uid\(\)/);
    expect(sql).toMatch(/REPAYMENT_EXCEEDS_OUTSTANDING_BALANCE/);
  });
});
