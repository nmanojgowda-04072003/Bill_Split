import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Bot, Send, ShieldCheck } from "lucide-react";
import { supabase } from "../../lib/supabase";

type Message = { role: "user" | "assistant"; text: string; error?: boolean };

const SUGGESTIONS = [
  "Summarize our trip spending",
  "Who owes whom?",
  "Suggest what to do next",
  "Find duplicate expenses"
];

export default function TripAssistant({ tripId, userId, firstName }: { tripId: string; userId: string; firstName: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasConsent, setHasConsent] = useState<boolean | null>(null);
  const [agree, setAgree] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("profiles").select("cloud_ai_consent").eq("id", userId).single()
      .then(({ data }) => setHasConsent(Boolean(data?.cloud_ai_consent)));
  }, [userId]);

  useEffect(() => { const el = threadRef.current; if (el && messages.length) el.scrollTop = el.scrollHeight; }, [messages, busy]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy || !supabase) return;
        setMessages(m => [...m, { role: "user", text }]);
    setInput("");
    setBusy(true);
    try {
      if (!hasConsent && agree) {
        const { error } = await supabase.from("profiles").update({ cloud_ai_consent: true }).eq("id", userId);
        if (error) throw new Error("Could not save your AI privacy consent. Please try again.");
        setHasConsent(true);
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Your session expired. Please sign in again.");
      const response = await fetch(`/api/trips/${tripId}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ question: text })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "The assistant could not reach the server. Check your connection and try again.");
      setMessages(m => [...m, { role: "assistant", text: body.data.answer }]);
    } catch (error) {
      setMessages(m => [...m, { role: "assistant", error: true, text: error instanceof Error ? error.message : "Something went wrong." }]);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) { e.preventDefault(); void ask(input); }
  const blocked = false;

  return <section className="panel assistant-panel">
    <div className="assistant-intro">
      <div className="assistant-bot"><Bot /><i className="bot-pulse" /></div>
      <div>
        <h2>Hi {firstName}! I'm your trip assistant.</h2>
        <p>Ask about this trip's spending, balances or settlements. I explain your data; I never change it.</p>
      </div>
    </div>

    {hasConsent === false && <label className="assistant-consent">
      <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
      <span>Optional: let Google Gemini write richer answers using this trip's expense summary. Leave unchecked and answers are computed privately inside TripSplit.</span>
    </label>}

    <div className="assistant-thread" aria-live="polite" ref={threadRef}>
      {messages.length === 0 && <div className="assistant-suggestions">
        {SUGGESTIONS.map(s => <button key={s} disabled={blocked || busy} onClick={() => void ask(s)}>“{s}”</button>)}
      </div>}
      {messages.map((m, i) => <div key={i} className={"bubble " + m.role + (m.error ? " error" : "")}>{m.text}</div>)}
      {busy && <div className="bubble assistant typing"><span /><span /><span /></div>}
      
    </div>

    <form className="assistant-input" onSubmit={submit}>
      <input value={input} maxLength={500} onChange={e => setInput(e.target.value)} placeholder="Ask anything about this trip…" aria-label="Ask the trip assistant" disabled={blocked} />
      <button className="primary" disabled={busy || blocked || input.trim().length < 2} aria-label="Send"><Send size={16} /></button>
    </form>
    <small className="assistant-note"><ShieldCheck size={12} /> Answers use only this trip's data. Amounts are calculated by TripSplit, not by AI.</small>
  </section>;
}
