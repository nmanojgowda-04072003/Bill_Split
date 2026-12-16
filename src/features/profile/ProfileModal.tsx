import { signOut } from "../../lib/session";
import Select from "../../components/Select";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { LogOut, Camera, Mail, Phone, User, X, Wallet, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase";

export type Profile = { full_name: string; phone: string | null; avatar_url: string | null; preferred_currency: string };
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "THB", "JPY", "AUD", "CAD"];
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

export function validateProfile(p: { full_name: string; phone: string }): string | null {
  if (!p.full_name.trim()) return "Please enter your name.";
  if (p.full_name.trim().length > 80) return "Name must be 80 characters or fewer.";
  if (p.phone.trim() && !PHONE_RE.test(p.phone.trim())) return "Enter a valid phone number, e.g. +91 98765 43210.";
  return null;
}

export default function ProfileModal({ userId, email, profile, onClose, onSaved }: {
  userId: string; email: string; profile: Profile; onClose: () => void; onSaved: (p: Profile) => void;
}) {
  const [name, setName] = useState(profile.full_name);
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [currency, setCurrency] = useState(profile.preferred_currency);
  const [avatar, setAvatar] = useState<string | null>(profile.avatar_url);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function pickPhoto(file?: File) {
    if (!file || !supabase) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setMsg({ ok: false, text: "Use a JPG, PNG or WebP image." });
    if (file.size > 2 * 1024 * 1024) return setMsg({ ok: false, text: "Photo must be under 2 MB." });
    setBusy(true); setMsg(null);
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false });
    if (error) { setBusy(false); return setMsg({ ok: false, text: "Photo upload failed: " + error.message }); }
    const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    // Save straight away so the photo sticks even if the form is closed without pressing Save.
    const { error: saveError } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", userId);
    setBusy(false);
    if (saveError) return setMsg({ ok: false, text: "Photo uploaded but couldn't be saved: " + saveError.message });
    setAvatar(url);
    onSaved({ full_name: name.trim() || profile.full_name, phone: phone.trim() || null, avatar_url: url, preferred_currency: currency });
    setMsg({ ok: true, text: "Photo updated." });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const problem = validateProfile({ full_name: name, phone });
    if (problem) return setMsg({ ok: false, text: problem });
    setBusy(true); setMsg(null);
    const next = { full_name: name.trim(), phone: phone.trim() || null, avatar_url: avatar, preferred_currency: currency };
    const { error } = await supabase.from("profiles").update(next).eq("id", userId);
    if (error) { setBusy(false); return setMsg({ ok: false, text: error.message }); }
    await supabase.auth.updateUser({ data: { full_name: next.full_name } });
    setBusy(false);
    onSaved(next);
    onClose();
  }

  return <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="modal profile-modal" role="dialog" aria-label="Your profile">
      <header><div><small>YOUR ACCOUNT</small><h2>Profile</h2><p>This is how your friends see you in trips.</p></div><button className="icon" onClick={onClose} aria-label="Close"><X /></button></header>
      <form onSubmit={save}>
        <div className="profile-photo">
          <div className="profile-avatar">{avatar ? <img src={avatar} alt="Your profile" /> : <span>{(name.trim()[0] || email[0] || "?").toUpperCase()}</span>}</div>
          <div className="profile-photo-actions">
            <button type="button" className="secondary-action" onClick={() => fileRef.current?.click()} disabled={busy}><Camera size={16} /> {avatar ? "Change photo" : "Add photo"}</button>
            {avatar && <button type="button" className="text-button" onClick={() => setAvatar(null)}><Trash2 size={14} /> Remove</button>}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
        <label>Full name<span className="field"><User /><input required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></span></label>
        <label>Phone number<span className="field"><Phone /><input type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+91 98765 43210" /></span></label>
        <label>Email<span className="field"><Mail /><input value={email} disabled readOnly /></span></label>
        <label>Preferred currency<span className="field"><Wallet /><Select title="Currency" value={currency} onChange={e => setCurrency(e.target.value)}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</Select></span></label>
        {msg && <div className={"notice" + (msg.ok ? "" : " err")}>{msg.text}</div>}
        <button className="primary full" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
      </form><button type="button" className="secondary-action profile-signout" onClick={()=>void signOut()}><LogOut size={16}/> Sign out</button>
    </section>
  </div>;
}
