import { useEffect, useState } from "react";
import { FileText, Receipt } from "lucide-react";
import { supabase } from "../../lib/supabase";

type Item = { id: string; title: string; amount_minor: number; expense_date: string; receipt_path?: string | null; status: string };

const isPdf = (path: string) => path.toLowerCase().endsWith(".pdf");

export default function ReceiptsGallery({ expenses, format }: { expenses: Item[]; format: (minor: number) => string }) {
  const items = expenses.filter(e => e.receipt_path && e.status === "confirmed");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const key = items.map(i => i.receipt_path).join("|");

  useEffect(() => {
    if (!supabase || items.length === 0) return;
    let alive = true;
    supabase.storage.from("trip-receipts").createSignedUrls(items.map(i => i.receipt_path!), 600).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) { setFailed(true); return; }
      setFailed(false);
      setUrls(Object.fromEntries(data.flatMap(d => (d.signedUrl && d.path ? [[d.path, d.signedUrl] as [string, string]] : []))));
    });
    return () => { alive = false; };
  }, [key]);

  return <section className="panel receipts-panel">
    <div className="panel-head"><div><h2>Trip receipts</h2><p>{items.length} attached to confirmed expenses.</p></div><Receipt size={19} /></div>
    {failed && <div className="notice">Some receipt previews couldn't be loaded.</div>}
    {items.length === 0
      ? <div className="empty"><div className="empty-icon"><Receipt /></div><h3>No receipts yet</h3><p>Attach a bill when adding an expense and it will appear here.</p></div>
      : <div className="receipt-grid">{items.map(item => {
          const url = urls[item.receipt_path!];
          return <a key={item.id} className="receipt-card" href={url} target="_blank" rel="noopener noreferrer" aria-disabled={!url} onClick={e => { if (!url) e.preventDefault(); }}>
            <div className="receipt-thumb">{!url ? <span className="receipt-loading" /> : isPdf(item.receipt_path!) ? <FileText size={34} /> : <img src={url} alt={"Receipt for " + item.title} loading="lazy" />}</div>
            <b>{format(Number(item.amount_minor))}</b>
            <small>{item.title} · {new Date(item.expense_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small>
          </a>;
        })}</div>}
  </section>;
}
