import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Bot, Camera, FileText, Image as ImageIcon, Paperclip, Send, ShieldCheck } from "lucide-react";
import { supabase } from "../../lib/supabase";
import Sheet from "../../components/Sheet";
import ExpenseCard from "./ExpenseCard";
import type { CardDraft } from "./ExpenseCard";
import { parseAmountText, parseExpense } from "./parseExpense";
import type { ChatExpense, ChatMember } from "./parseExpense";
import { readBill } from "../receipts/readBill";
import { getPlace } from "../../lib/location";
import type { Place } from "../../lib/location";

type Message = { role: "user" | "assistant"; text: string; error?: boolean; card?: CardDraft; image?: string };

const SUGGESTIONS = [
  "I paid 900 for food",
  "Who owes whom?",
  "Summarize our trip spending",
  "Suggest what to do next",
  "Find duplicate expenses"
];

export default function TripAssistant({ tripId, userId, firstName, currency, members, locked, onSaved, onEdit }: {
  tripId: string; userId: string; firstName: string; currency: string; members: ChatMember[]; locked: boolean;
  onSaved: () => void; onEdit: (draft: CardDraft) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [hasConsent, setHasConsent] = useState<boolean | null>(null);
  const [agree, setAgree] = useState(false);
  const [attach, setAttach] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  // an expense still waiting for its amount
  const waiting = useRef<ChatExpense | null>(null);
  const place = useRef<Promise<Place | null>>(Promise.resolve(null));
  const camRef = useRef<HTMLInputElement>(null), galRef = useRef<HTMLInputElement>(null), pdfRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("profiles").select("cloud_ai_consent").eq("id", userId).single()
      .then(({ data }) => setHasConsent(Boolean(data?.cloud_ai_consent)));
  }, [userId]);

  // show the start of a new expense card, otherwise the newest message
  useEffect(() => {
    const el = threadRef.current;
    if (!el || !messages.length) return;
    const last = el.querySelector<HTMLElement>(".bubble:last-of-type");
    el.scrollTo({ top: messages[messages.length - 1].card && last ? last.offsetTop - 8 : el.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const today = () => new Date().toISOString().slice(0, 10);
  const say = (message: Message) => setMessages(m => [...m, message]);

  async function allowedAi() {
    if (!supabase) return false;
    if (hasConsent) return true;
    if (!agree) return false;
    const { error } = await supabase.from("profiles").update({ cloud_ai_consent: true }).eq("id", userId);
    if (error) return false;
    setHasConsent(true);
    return true;
  }

  // AI tidies up the wording when it is allowed; the on-device reading is used if it can't
  async function improve(text: string, expense: ChatExpense): Promise<ChatExpense> {
    // no need to spend AI on a sentence that is already clear
    if (expense.amount && expense.title !== "Expense") return expense;
    if (!supabase || !await allowedAi()) return expense;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return expense;
      const response = await fetch("/api/ai/parse-expense", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ text, cloudProcessingConfirmed: true }) });
      if (!response.ok) return expense;
      const ai = (await response.json()).data ?? {};
      return { ...expense, title: ai.title || expense.title, category: ai.category && ai.category !== "other" ? ai.category : expense.category, amount: expense.amount ?? (ai.amount_minor ? ai.amount_minor / 100 : null) };
    } catch { return expense; }
  }

  function showCard(expense: ChatExpense, extra: Partial<CardDraft> = {}) {
    say({ role: "assistant", text: "Check this, untick anyone who didn't share it, then add it.",
      card: { title: expense.title, amount: expense.amount ? String(expense.amount) : "", category: expense.category, date: today(), paidBy: expense.paidBy, participants: expense.participants, ...extra } });
  }

  // returns true when the message was about adding an expense
  async function addFromText(text: string) {
    if (waiting.current && /^\s*(₹|rs\.?)?\s*[\d,.]+\s*k?\s*(rs|rupees)?\s*$/i.test(text)) {
      const expense = { ...waiting.current, amount: parseAmountText(text) };
      say({ role: "user", text }); setInput(""); waiting.current = null; showCard(expense);
      return true;
    }
    const parsed = parseExpense(text, members, userId);
    if (!parsed) return false;
    say({ role: "user", text }); setInput("");
    if (parsed.kind === "repayment") { say({ role: "assistant", text: "That sounds like paying someone back. Open Settle up and tap “I have paid this”." }); return true; }
    setBusy(true);
    const expense = await improve(text, parsed.expense);
    setBusy(false);
    if (!expense.amount) { waiting.current = expense; say({ role: "assistant", text: `How much was ${expense.title.toLowerCase()}?` }); }
    else showCard(expense);
    return true;
  }

  function choose(picker: HTMLInputElement | null) { place.current = getPlace(); setAttach(false); picker?.click(); }

  async function addFromFile(file?: File) {
    if (!file || busy) return;
    if (file.size > 12 * 1024 * 1024) { say({ role: "assistant", error: true, text: "That file is too big. Please pick one under 12 MB." }); return; }
    say({ role: "user", text: file.name, image: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined });
    setBusy(true);
    try {
      const bill = await readBill(file, await allowedAi(), setStatus);
      showCard({ title: bill.title, amount: Number(bill.amount) || null, category: bill.category || "other", paidBy: userId, participants: members.map(m => m.id) },
        { date: bill.date || today(), file, place: await place.current });
    } catch (error) {
      say({ role: "assistant", error: true, text: error instanceof Error ? error.message : "We couldn't read this bill." });
    } finally { setBusy(false); setStatus(""); }
  }

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy || !supabase) return;
    if (await addFromText(text)) return;
    waiting.current = null;
    say({ role: "user", text });
    setInput("");
    setBusy(true);
    try {
      await allowedAi();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Your session expired. Please sign in again.");
      const response = await fetch(`/api/trips/${tripId}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ question: text })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "The assistant could not reach the server. Check your connection and try again.");
      say({ role: "assistant", text: body.data.answer });
    } catch (error) {
      say({ role: "assistant", error: true, text: error instanceof Error ? error.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) { e.preventDefault(); void ask(input); }

  return <section className="chat">
    <div className="chat-thread" aria-live="polite" ref={threadRef}>
      {messages.length === 0 && <div className="chat-welcome">
        <div className="assistant-intro">
          <div className="assistant-bot"><Bot /><i className="bot-pulse" /></div>
          <div>
            <h2>Hi {firstName}! I'm your trip assistant.</h2>
            <p>Tell me what you spent, send a bill, or ask about balances.</p>
          </div>
        </div>
        {hasConsent === false && <label className="chat-consent">
          <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
          <span>Optional: let Google Gemini read your bills and messages and write richer answers. Leave unchecked and everything is worked out inside TripSplit.</span>
        </label>}
        <button type="button" className="chat-scan" disabled={busy} onClick={() => setAttach(true)}><Camera size={18} /> Send a bill: camera, gallery or PDF</button>
        <div className="assistant-suggestions">{SUGGESTIONS.map(q => <button type="button" key={q} disabled={busy} onClick={() => void ask(q)}>“{q}”</button>)}</div>
        <small className="assistant-note"><ShieldCheck size={12} /> Uses only this trip's data. Nothing is saved until you tap Add.</small>
      </div>}
      {messages.map((m, i) => <div key={i} className={"bubble " + m.role + (m.error ? " error" : "") + (m.card ? " with-card" : "")}>
        {m.image && <img className="bubble-image" src={m.image} alt="Your bill" />}
        {m.text}
        {m.card && <ExpenseCard tripId={tripId} userId={userId} currency={currency} members={members} initial={m.card} locked={locked} onEdit={onEdit}
          onSaved={summary => { say({ role: "assistant", text: summary }); onSaved(); }} />}
      </div>)}
      {busy && <div className="bubble assistant typing"><span /><span /><span />{status && <small>{status}</small>}</div>}
    </div>

    {messages.length > 0 && <div className="chat-chips chat-quick">{SUGGESTIONS.map(s => <button type="button" key={s} disabled={busy} onClick={() => void ask(s)}>{s}</button>)}</div>}

    <form className="chat-input" onSubmit={submit}>
      <button type="button" className="chat-btn" disabled={busy} onClick={() => setAttach(true)} aria-label="Attach a bill"><Paperclip size={20} /></button>
      <input value={input} maxLength={500} onChange={e => setInput(e.target.value)} placeholder="I paid 900 for food…" aria-label="Message the trip assistant" enterKeyHint="send" />
      <button className="chat-btn send" disabled={busy || input.trim().length < 2} aria-label="Send"><Send size={18} /></button>
    </form>

    <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void addFromFile(e.target.files?.[0]); e.target.value = ""; }} />
    <input ref={galRef} type="file" accept="image/*" hidden onChange={e => { void addFromFile(e.target.files?.[0]); e.target.value = ""; }} />
    <input ref={pdfRef} type="file" accept="application/pdf" hidden onChange={e => { void addFromFile(e.target.files?.[0]); e.target.value = ""; }} />
    {attach && <Sheet title="Send a bill" onClose={() => setAttach(false)}><div className="picker-list">
      <button type="button" className="picker-option chat-source" data-item onClick={() => choose(camRef.current)}><span><Camera size={18} /> Take a photo</span></button>
      <button type="button" className="picker-option chat-source" data-item onClick={() => choose(galRef.current)}><span><ImageIcon size={18} /> Choose from gallery</span></button>
      <button type="button" className="picker-option chat-source" data-item onClick={() => choose(pdfRef.current)}><span><FileText size={18} /> Upload a PDF</span></button>
    </div></Sheet>}
  </section>;
}
