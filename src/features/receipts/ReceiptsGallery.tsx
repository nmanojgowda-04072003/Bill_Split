import { useEffect, useMemo, useState } from "react";
import { FileText, Receipt } from "lucide-react";
import { supabase } from "../../lib/supabase";

type Expense = { id: string; title: string; amount_minor: number; expense_date: string; receipt_path?: string | null; status: string };
type Payment = { id: string; payer_id: string; recipient_id: string; amount_minor: number; status: string; recorded_at: string; proof_path: string };
type Item = { key: string; kind: "bill" | "payment"; path: string; title: string; amount: number; date: string; note?: string };
type Filter = "all" | "bills" | "payments";

const isPdf = (path: string) => path.toLowerCase().endsWith(".pdf");

export default function ReceiptsGallery({ tripId, expenses, nameOf, format }: {
  tripId: string; expenses: Expense[]; nameOf: (id: string) => string; format: (minor: number) => string;
}) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.from("settlements").select("id,payer_id,recipient_id,amount_minor,status,recorded_at,proof_path")
      .eq("trip_id", tripId).not("proof_path", "is", null).order("recorded_at", { ascending: false })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setFailed(true); else setPayments((data ?? []) as Payment[]);
      });
    return () => { alive = false; };
  }, [tripId]);

  const items = useMemo<Item[]>(() => [
    ...expenses.filter(e => e.receipt_path && e.status === "confirmed").map(e => ({
      key: "b" + e.id, kind: "bill" as const, path: e.receipt_path!, title: e.title, amount: Number(e.amount_minor), date: e.expense_date
    })),
    ...payments.map(p => ({
      key: "p" + p.id, kind: "payment" as const, path: p.proof_path,
      title: `${nameOf(p.payer_id)} → ${nameOf(p.recipient_id)}`, amount: Number(p.amount_minor), date: p.recorded_at, note: p.status
    }))
  ].sort((a, b) => b.date.localeCompare(a.date)), [expenses, payments, nameOf]);

  const bills = items.filter(i => i.kind === "bill").length;
  const visible = items.filter(i => filter === "all" || (filter === "bills" ? i.kind === "bill" : i.kind === "payment"));
  const pathKey = items.map(i => i.path).join("|");

  useEffect(() => {
    if (!supabase || items.length === 0) return;
    let alive = true;
    supabase.storage.from("trip-receipts").createSignedUrls(items.map(i => i.path), 600).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) { setFailed(true); return; }
      setUrls(Object.fromEntries(data.flatMap(d => (d.signedUrl && d.path ? [[d.path, d.signedUrl] as [string, string]] : []))));
    });
    return () => { alive = false; };
  }, [pathKey]);

  const chips: Array<[Filter, string, number]> = [["all", "All", items.length], ["bills", "Bills", bills], ["payments", "Payments", items.length - bills]];

  return <section className="panel receipts-panel">
    <div className="panel-head"><div><h2>Receipts</h2><p>Bills attached to expenses and screenshots attached to repayments.</p></div><Receipt size={19} /></div>
    <div className="chips" role="group" aria-label="Filter receipts">
      {chips.map(([key, label, count]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <span>{count}</span></button>)}
    </div>
    {failed && <div className="notice">Some previews couldn't be loaded.</div>}
    {visible.length === 0
      ? <div className="empty"><div className="empty-icon"><Receipt /></div><h3>{filter === "payments" ? "No payment screenshots" : filter === "bills" ? "No bills attached" : "Nothing here yet"}</h3><p>{filter === "payments" ? "Attach a screenshot when you record a repayment and it will show up here." : "Attach a bill when adding an expense and it will show up here."}</p></div>
      : <div className="receipt-grid">{visible.map(item => {
          const url = urls[item.path];
          return <a key={item.key} className="receipt-card" href={url} target="_blank" rel="noopener noreferrer" aria-disabled={!url} onClick={e => { if (!url) e.preventDefault(); }}>
            <div className="receipt-thumb">{!url ? <span className="receipt-loading" /> : isPdf(item.path) ? <FileText size={34} /> : <img src={url} alt={(item.kind === "bill" ? "Receipt for " : "Payment screenshot, ") + item.title} loading="lazy" />}</div>
            <b>{format(item.amount)}</b>
            <small>{item.title}</small>
            <small>{item.kind === "payment" ? "Payment · " + item.note : "Bill"} · {new Date(item.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small>
          </a>;
        })}</div>}
  </section>;
}
