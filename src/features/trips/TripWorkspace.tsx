import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Plus, Receipt, Users, Wallet, CalendarDays, MapPin, X, CheckCircle2, CircleDollarSign, UserPlus, Copy, ScanText, MoreHorizontal, FileUp, ShieldCheck, FileDown, FileSpreadsheet } from "lucide-react";
import { extractReceiptText, redactSensitiveText } from "../receipts/ocr";
import { exportTripPdf, exportTripExcel } from "../reports/export";
import { supabase } from "../../lib/supabase";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { calculateBudgetSummary } from "./budget";
import TripAssistant from "../assistant/TripAssistant";
import ReceiptsGallery from "../receipts/ReceiptsGallery";
import ActivityFeed from "../activity/ActivityFeed";
import { coverPhotoPath, uploadCover, useCoverUrls } from "./cover";
import { compressImage, imageExtension } from "../../lib/image";

type Trip = { id: string; name: string; destination: string; start_date: string; end_date: string; currency: string; status: string; estimated_budget_minor?: number|null; cover_image_path?: string|null };
type Member = { user_id: string; role: string; profiles?: { full_name: string; email: string } | null };
type Expense = { id: string; title: string; category: string; amount_minor: number; expense_date: string; paid_by: string; created_by: string; split_method: "equal"|"exact"|"percentage"|"shares"|"custom"; receipt_path?: string | null; status: string; profiles?: { full_name: string } | null };
type ExpenseRevision = { id:string; changed_by:string; previous_record:Record<string,unknown>; previous_splits:Array<{user_id:string;share_minor:number;percentage_basis_points?:number|null;share_units?:number|null}>; created_at:string };
type ExpenseDetailSplit = { user_id:string; share_minor:number; percentage_basis_points?:number|null; share_units?:number|null };
type ExpenseAuditEvent = { id:string; event_type:string; actor_id:string|null; metadata:Record<string,unknown>; created_at:string };
type AdminPermissions = { can_manage_invitations:boolean; can_approve_requests:boolean; can_manage_members:boolean; can_review_expenses:boolean };
type AdminDraft = { isAdmin:boolean; manage_invitations:boolean; approve_requests:boolean; manage_members:boolean; review_expenses:boolean };

const currency = (minor: number, code: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(minor / 100);

export default function TripWorkspace({ trip, userId, onBack, onCoverChanged }: { trip: Trip; userId: string; onBack: () => void; onCoverChanged?: (path: string) => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balances, setBalances] = useState<Array<{user_id:string;net_minor:number}>>([]);
  const [suggestions, setSuggestions] = useState<Array<{fromUserId:string;toUserId:string;amountMinor:number}>>([]);
  const [pendingPayments, setPendingPayments] = useState<Array<{id:string;payer_id:string;recipient_id:string;amount_minor:number;recorded_at:string;proof_path?:string|null}>>([]);
  const [loading, setLoading] = useState(true);
  const [ledgerLocked, setLedgerLocked] = useState(false);
  const [payDraft, setPayDraft] = useState<{fromUserId:string;toUserId:string;amountMinor:number}|null>(null);
  const [proofFile, setProofFile] = useState<File|null>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const photoPath = coverPhotoPath(trip);
  const coverUrls = useCoverUrls(photoPath ? [photoPath] : []);
  const [tab, setTab] = useState<"overview"|"expenses"|"balances"|"members"|"receipts"|"activity"|"assistant">("overview");
  const [tripStatus, setTripStatus] = useState(trip.status);
  const [budgetMinor,setBudgetMinor]=useState<number|null>(trip.estimated_budget_minor??null);
  const [budgetInput,setBudgetInput]=useState(trip.estimated_budget_minor==null?"":(trip.estimated_budget_minor/100).toFixed(2));
  const [showBudgetEditor,setShowBudgetEditor]=useState(false);
  const [budgetBusy,setBudgetBusy]=useState(false);
  const [adminPermissions,setAdminPermissions]=useState<AdminPermissions|null>(null);
  const [pendingRequests,setPendingRequests]=useState<Member[]>([]);
  const [showAdminManager,setShowAdminManager]=useState(false);
  const [adminTargetId,setAdminTargetId]=useState("");
  const [adminDraft,setAdminDraft]=useState<AdminDraft>({isAdmin:false,manage_invitations:false,approve_requests:false,manage_members:false,review_expenses:false});
  const [showForm, setShowForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense|null>(null);
  const [selectedExpense, setSelectedExpense] = useState<Expense|null>(null);
  const [detailSplits, setDetailSplits] = useState<ExpenseDetailSplit[]>([]);
  const [expenseRevisions, setExpenseRevisions] = useState<ExpenseRevision[]>([]);
  const [expenseEvents, setExpenseEvents] = useState<ExpenseAuditEvent[]>([]);
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showSmartAdd, setShowSmartAdd] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File|null>(null);
  const [ocrText, setOcrText] = useState("");
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [smartError, setSmartError] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [splitMethod, setSplitMethod] = useState<"equal"|"exact"|"percentage"|"shares">("equal");
  const [splitValues, setSplitValues] = useState<Record<string,string>>({});
  const [category, setCategory] = useState("food");
  const [paidBy, setPaidBy] = useState(userId);
  const [participants, setParticipants] = useState<string[]>([userId]);
  const [date, setDate] = useState(new Date().toISOString().slice(0,10));

  const nameOf = (id:string) => members.find(m=>m.user_id===id)?.profiles?.full_name || members.find(m=>m.user_id===id)?.profiles?.email || "Trip member";

  async function refresh() {
    if (!supabase) return;
    setLoading(true);
    const [memberResult, expenseResult, balanceResult, settlementResult, tripResult, permissionResult, requestResult] = await Promise.all([
      supabase.from("trip_members").select("user_id,role,profiles(full_name,email)").eq("trip_id", trip.id).eq("status", "active"),
      supabase.from("expenses").select("id,title,category,amount_minor,expense_date,paid_by,created_by,split_method,receipt_path,status,profiles!expenses_paid_by_fkey(full_name)").eq("trip_id", trip.id).in("status", ["confirmed","reversed"]).order("expense_date", {ascending:false}).limit(500),
      supabase.rpc("get_trip_net_balances", {p_trip_id:trip.id}),
      supabase.from("settlements").select("id,payer_id,recipient_id,amount_minor,recorded_at,proof_path").eq("trip_id",trip.id).eq("status","pending").order("recorded_at",{ascending:false}),
      supabase.from("trips").select("ledger_locked,estimated_budget_minor,status").eq("id",trip.id).single(),
      supabase.from("trip_admin_permissions").select("can_manage_invitations,can_approve_requests,can_manage_members,can_review_expenses").eq("trip_id",trip.id).eq("user_id",userId).maybeSingle(),
      supabase.from("trip_members").select("user_id,role,profiles(full_name,email)").eq("trip_id",trip.id).eq("status","pending")
    ]);
    if (memberResult.error) setNotice("Could not load trip members. Check the membership policies.");
    else {
      const loaded = (memberResult.data ?? []) as unknown as Member[];
      setMembers(loaded);
      setParticipants(current => current.length ? current.filter(id => loaded.some(m => m.user_id === id)) : loaded.map(m => m.user_id));
    }
    if (expenseResult.error) setNotice("Could not load expenses. Please refresh and try again.");
    else setExpenses((expenseResult.data ?? []) as unknown as Expense[]);
    if (balanceResult.error) setNotice("Could not calculate balances.");
    else setBalances((balanceResult.data ?? []) as Array<{user_id:string;net_minor:number}>);
    if (settlementResult.error) setNotice("Could not load pending repayment requests.");
    else setPendingPayments((settlementResult.data ?? []) as Array<{id:string;payer_id:string;recipient_id:string;amount_minor:number;recorded_at:string;proof_path?:string|null}>);
    if (!tripResult.error) { setLedgerLocked(Boolean(tripResult.data.ledger_locked)); setTripStatus(tripResult.data.status as string); setBudgetMinor(tripResult.data.estimated_budget_minor==null?null:Number(tripResult.data.estimated_budget_minor)); }
    if (!permissionResult.error) setAdminPermissions(permissionResult.data as AdminPermissions|null);
    if (!requestResult.error) setPendingRequests((requestResult.data??[]) as unknown as Member[]);
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      const response = await fetch(`/api/trips/${trip.id}/settlement-suggestions`, {
        headers: { Authorization: `Bearer ${sessionData.session.access_token}` }
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setSuggestions(body.data ?? []);
      else setNotice("Settlement suggestions are temporarily unavailable.");
    }
    setLoading(false);
  }
  useEffect(() => { void refresh(); }, [trip.id]);

  const total = useMemo(() => expenses.filter(item=>item.status==="confirmed").reduce((sum, item) => sum + Number(item.amount_minor), 0), [expenses]);
  const budgetSummary=useMemo(()=>calculateBudgetSummary(budgetMinor,total),[budgetMinor,total]);
  const spendingOverTime=useMemo(()=>{
    const totals=new Map<string,number>();
    for(const item of expenses){if(item.status!=="confirmed")continue;const key=item.expense_date.slice(0,10);totals.set(key,(totals.get(key)??0)+Number(item.amount_minor)/100);}
    return [...totals.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date,amount])=>({date:new Date(date+"T00:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short"}),amount}));
  },[expenses]);
  const memberContributions=useMemo(()=>{
    const totals=new Map<string,number>();
    for(const item of expenses)if(item.status==="confirmed")totals.set(item.paid_by,(totals.get(item.paid_by)??0)+Number(item.amount_minor)/100);
    return [...totals.entries()].map(([userId,amount])=>({member:nameOf(userId),amount})).sort((a,b)=>b.amount-a.amount);
  },[expenses,members]);
  const expenseCountsByCategory=useMemo(()=>{
    const counts=new Map<string,number>();
    for(const item of expenses)if(item.status==="confirmed")counts.set(item.category,(counts.get(item.category)??0)+1);
    return [...counts.entries()].map(([category,count])=>({category,count}));
  },[expenses]);
  const memberBalances=useMemo(()=>balances.map(item=>({member:nameOf(item.user_id),balance:Number(item.net_minor)/100})),[balances,members]);
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of expenses) if(item.status==="confirmed") totals.set(item.category, (totals.get(item.category) ?? 0) + Number(item.amount_minor));
    return [...totals.entries()].map(([name, value]) => ({ name, value }));
  }, [expenses]);
  const currentRole=members.find(m=>m.user_id===userId)?.role??"member";
  const isCreator=currentRole==="creator";
  const canInvite=isCreator||Boolean(adminPermissions?.can_manage_invitations);
  const canApproveRequests=isCreator||Boolean(adminPermissions?.can_approve_requests);
  const canManageMembers=isCreator||Boolean(adminPermissions?.can_manage_members);
  const canReviewExpenses=isCreator||Boolean(adminPermissions?.can_review_expenses);
  const split = useMemo(() => {
    const amountMatch=/^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
    if(!amountMatch||participants.length===0)return [];
    const total=BigInt(amountMatch[1])*100n+BigInt((amountMatch[2]??"").padEnd(2,"0")||"0");
    if(total<=0n||total>BigInt(Number.MAX_SAFE_INTEGER))return [];
    if(splitMethod==="exact"){
      const rows=participants.map(userId=>{
        const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec((splitValues[userId]??"").trim());
        if(!m)return null;
        const value=BigInt(m[1])*100n+BigInt((m[2]??"").padEnd(2,"0")||"0");
        return {userId,shareMinor:Number(value)};
      });
      if(rows.some(row=>!row||!Number.isSafeInteger(row.shareMinor)))return [];
      const valid=rows as Array<{userId:string;shareMinor:number}>;
      return valid.reduce((sum,row)=>sum+BigInt(row.shareMinor),0n)===total?valid:[];
    }
    let weights:bigint[];
    let meta:Array<{basisPoints?:number;shareUnits?:number}>=participants.map(()=>({}));
    if(splitMethod==="percentage"){
      const points=participants.map((id,index)=>{
        const base=Math.floor(10000/participants.length);
        const defaultBps=base+(index===participants.length-1?10000-base*participants.length:0);
        const m=/^(\d{1,3})(?:\.(\d{1,2}))?$/.exec((splitValues[id]??(defaultBps/100).toFixed(2)).trim());
        return m?Number(m[1])*100+Number((m[2]??"").padEnd(2,"0")||"0"):NaN;
      });
      if(points.some(v=>!Number.isSafeInteger(v)||v<0)||points.reduce((s,v)=>s+v,0)!==10000)return [];
      weights=points.map(BigInt);meta=points.map(basisPoints=>({basisPoints}));
    }else if(splitMethod==="shares"){
      const units=participants.map(id=>/^[1-9]\d*$/.test((splitValues[id]??"1").trim())?Number(splitValues[id]??"1"):NaN);
      if(units.some(v=>!Number.isSafeInteger(v)||v<=0))return [];
      weights=units.map(BigInt);meta=units.map(shareUnits=>({shareUnits}));
    }else weights=participants.map(()=>1n);
    const weightTotal=weights.reduce((s,v)=>s+v,0n);
    const rows=participants.map((userId,index)=>{const n=total*weights[index];return {userId,index,amount:n/weightTotal,remainder:n%weightTotal};});
    let remaining=total-rows.reduce((s,row)=>s+row.amount,0n);
    const order=[...rows].sort((a,b)=>a.remainder===b.remainder?a.index-b.index:a.remainder>b.remainder?-1:1);
    for(let i=0;remaining>0n;i++,remaining--)order[i].amount+=1n;
    return rows.map(row=>({userId:row.userId,shareMinor:Number(row.amount),...meta[row.index]}));
  },[amount,participants,splitMethod,splitValues]);

  async function openExpenseDetails(expense:Expense) {
    if(!supabase)return;
    setSelectedExpense(expense);setDetailsBusy(true);setDetailSplits([]);setExpenseRevisions([]);setExpenseEvents([]);
    const [splitResult,revisionResult,eventResult]=await Promise.all([
      supabase.from("expense_splits").select("user_id,share_minor,percentage_basis_points,share_units").eq("expense_id",expense.id),
      supabase.from("expense_revisions").select("id,changed_by,previous_record,previous_splits,created_at").eq("expense_id",expense.id).order("created_at",{ascending:false}).limit(30),
      supabase.from("activity_events").select("id,event_type,actor_id,metadata,created_at").eq("entity_type","expense").eq("entity_id",expense.id).order("created_at",{ascending:false}).limit(50)
    ]);
    if(splitResult.error||revisionResult.error||eventResult.error)setNotice("Some expense history could not be loaded. Check your trip access.");
    setDetailSplits((splitResult.data??[]) as ExpenseDetailSplit[]);
    setExpenseRevisions((revisionResult.data??[]) as unknown as ExpenseRevision[]);
    setExpenseEvents((eventResult.data??[]) as unknown as ExpenseAuditEvent[]);
    setDetailsBusy(false);
  }

  async function openEdit(expense:Expense) {
    if(!supabase)return;
    const {data,error}=await supabase.from("expense_splits").select("user_id,share_minor,percentage_basis_points,share_units").eq("expense_id",expense.id);
    if(error){setNotice("Could not load the original participant split.");return;}
    setEditingExpense(expense);
    setTitle(expense.title);
    setAmount((Number(expense.amount_minor)/100).toFixed(2));
    setCategory(expense.category);
    setPaidBy(expense.paid_by);
    setDate(new Date(expense.expense_date).toISOString().slice(0,10));
    setSplitMethod(expense.split_method==="custom"?"exact":expense.split_method);
    setParticipants((data??[]).map(row=>row.user_id));
    setSplitValues(Object.fromEntries((data??[]).map(row=>[row.user_id,expense.split_method==="percentage"?String((row.percentage_basis_points??0)/100):expense.split_method==="shares"?String(row.share_units??1):(Number(row.share_minor)/100).toFixed(2)])));
    setShowForm(true);
  }

  async function loadAdminDraft(memberId:string) {
    setAdminTargetId(memberId);
    const member=members.find(item=>item.user_id===memberId);
    if(!member||member.role!=="admin"||!supabase) {
      setAdminDraft({isAdmin:member?.role==="admin",manage_invitations:false,approve_requests:false,manage_members:false,review_expenses:false});
      return;
    }
    const {data,error}=await supabase.from("trip_admin_permissions")
      .select("can_manage_invitations,can_approve_requests,can_manage_members,can_review_expenses")
      .eq("trip_id",trip.id).eq("user_id",memberId).maybeSingle();
    if(error){setNotice("Could not load existing admin permissions.");return;}
    setAdminDraft({
      isAdmin:true,
      manage_invitations:Boolean(data?.can_manage_invitations),
      approve_requests:Boolean(data?.can_approve_requests),
      manage_members:Boolean(data?.can_manage_members),
      review_expenses:Boolean(data?.can_review_expenses)
    });
  }

  async function saveAdminPermissions(e:FormEvent) {
    e.preventDefault();
    if(!supabase||!adminTargetId)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    setBusy(true);
    const response=await fetch("/api/trips/"+trip.id+"/admins/"+adminTargetId,{
      method:"PUT",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},
      body:JSON.stringify(adminDraft)
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Admin permissions could not be saved.");
    else {setNotice(adminDraft.isAdmin?"Trip admin permissions updated.":"Trip admin access revoked.");setShowAdminManager(false);await refresh();}
    setBusy(false);
  }

  async function removeMember(memberId:string) {
    if(!supabase||!window.confirm("Remove this member from the trip? Their historical financial activity will be retained."))return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch("/api/trips/"+trip.id+"/members/"+memberId,{
      method:"DELETE",headers:{Authorization:"Bearer "+session.access_token}
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Member could not be removed.");
    else {setNotice("Member removed. Historical expenses and activity remain intact.");await refresh();}
  }

  async function reviewJoinRequest(memberId:string,approve:boolean) {
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch("/api/trips/"+trip.id+"/join-requests/"+memberId+"/review",{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},
      body:JSON.stringify({approve})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Join request could not be reviewed.");
    else {setNotice(approve?"Member request approved.":"Member request rejected.");await refresh();}
  }

  async function saveBudget(e:FormEvent) {
    e.preventDefault();
    if(!supabase)return;
    const parsed=budgetInput.trim()===""?null:Number(budgetInput);
    if(parsed!==null&&(!Number.isFinite(parsed)||parsed<0||!Number.isSafeInteger(Math.round(parsed*100)))) {
      setNotice("Enter a valid non-negative budget amount.");
      return;
    }
    const nextBudget=parsed===null?null:Math.round(parsed*100);
    setBudgetBusy(true);
    const {data,error}=await supabase.from("trips")
      .update({estimated_budget_minor:nextBudget})
      .eq("id",trip.id)
      .select("estimated_budget_minor")
      .single();
    if(error){setNotice("Budget could not be saved. Only the trip creator can change it.");}
    else {setBudgetMinor(data.estimated_budget_minor==null?null:Number(data.estimated_budget_minor));setBudgetInput(data.estimated_budget_minor==null?"":(Number(data.estimated_budget_minor)/100).toFixed(2));setShowBudgetEditor(false);setNotice("Trip budget updated. Financial balances and settlements are unchanged.");}
    setBudgetBusy(false);
  }

  async function toggleLedger() {
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch("/api/trips/"+trip.id+"/ledger",{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},
      body:JSON.stringify({locked:!ledgerLocked})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Ledger state could not be changed.");
    else {setLedgerLocked(Boolean(body.data.ledgerLocked));setNotice(body.data.ledgerLocked?"Expense ledger locked. New financial changes are disabled.":"Expense ledger unlocked.");}
  }

  async function changeTripStatus(next:"active"|"completed"|"archived") {
    if(!supabase)return;
    const warn=next==="completed"?"Mark this trip as completed? Outstanding balances stay open and can still be settled."
      :next==="archived"?"Archive this trip? The ledger will be locked.":null;
    if(warn&&!window.confirm(warn))return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch("/api/trips/"+trip.id+"/status",{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},
      body:JSON.stringify({status:next})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Trip status could not be changed.");
    else {setTripStatus(body.data.status);setLedgerLocked(Boolean(body.data.ledgerLocked));setNotice("Trip marked as "+body.data.status+".");}
  }

  async function openReceipt(path:string) {
    if(!supabase)return;
    const {data,error}=await supabase.storage.from("trip-receipts").createSignedUrl(path,60);
    if(error||!data.signedUrl){setNotice("This receipt could not be opened.");return;}
    const link=document.createElement("a");
    link.href=data.signedUrl;link.target="_blank";link.rel="noopener noreferrer";
    document.body.appendChild(link);link.click();link.remove();
  }

  async function reverseExpense(expense:Expense) {
    if(!supabase)return;
    const reason=window.prompt(`Why are you reversing "${expense.title}"?`);
    if(!reason||reason.trim().length<3)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch(`/api/expenses/${expense.id}/reverse`,{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
      body:JSON.stringify({reason:reason.trim()})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Expense could not be reversed.");
    else {setNotice("Expense reversed. Its history remains available for audit.");await refresh();}
  }

  async function addExpense(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const totalMinor = Math.round(Number(amount) * 100);
    if (split.reduce((sum, item) => sum + item.shareMinor, 0) !== totalMinor) {
      setNotice("The participant shares do not reconcile. Check the amount and participants.");
      return;
    }
    setBusy(true); setNotice("");
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setBusy(false); setNotice("Your session expired. Please sign in again."); return; }

    let receiptPath: string | null = null;
    if (!editingExpense && receiptFile) {
      const extension = receiptFile.name.split(".").pop()?.toLowerCase() || "bin";
      receiptPath = trip.id + "/" + userId + "/" + crypto.randomUUID() + "." + extension;
      const { error: uploadError } = await supabase.storage.from("trip-receipts").upload(receiptPath, receiptFile, {
        contentType: receiptFile.type,
        upsert: false
      });
      if (uploadError) {
        setBusy(false);
        setNotice("Receipt upload failed. The expense was not saved. You can retry or continue without the receipt.");
        return;
      }
    }

    const endpoint = editingExpense ? "/api/expenses/" + editingExpense.id : "/api/trips/" + trip.id + "/expenses";
    const response = await fetch(endpoint, {
      method: editingExpense ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
      body: JSON.stringify({
        title,
        amountMinor: totalMinor,
        expenseDate: new Date(date + "T12:00:00").toISOString(),
        paidBy,
        category,
        splitMethod,
        splits: split,
        idempotencyKey: crypto.randomUUID(),
        receiptPath
      })
    }).catch(() => null);

    if (!response) {
      setBusy(false);
      setNotice("The server could not be reached. Check your connection before retrying.");
      return;
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (receiptPath) await supabase.storage.from("trip-receipts").remove([receiptPath]);
      setNotice(result.message || "Expense could not be saved. Your data has not been confirmed.");
    } else {
      setShowForm(false); setEditingExpense(null); setTitle(""); setAmount(""); setReceiptFile(null);
      await refresh();
    }
    setBusy(false);
  }

  async function exportReport(format:"pdf"|"xlsx") {
    setExportBusy(true);
    try {
      const args={trip,expenses:expenses.filter(item=>item.status==="confirmed"),balances,members};
      if(format==="pdf") await exportTripPdf(args);
      else await exportTripExcel(args);
    } catch {
      setNotice("The report could not be generated. Please try again.");
    } finally {setExportBusy(false);}
  }

  async function runLocalOcr() {
    if(!receiptFile)return;
    setOcrBusy(true);setSmartError("");setOcrText("");setOcrProgress(0);
    try {
      const text=await extractReceiptText(receiptFile,setOcrProgress);
      const redacted=redactSensitiveText(text);
      if(redacted.length<10)throw new Error("Very little text was recognized. You can enter the expense manually.");
      setOcrText(redacted);
    } catch(error) {
      setSmartError(error instanceof Error?error.message:"Receipt could not be read.");
    } finally {setOcrBusy(false);}
  }

  async function runAiExtraction() {
    if(!supabase||!ocrText)return;
    if(!aiConsent){setSmartError("Confirm cloud AI processing to continue.");return;}
    setAiBusy(true);setSmartError("");
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setAiBusy(false);setSmartError("Your session expired. Please sign in again.");return;}
    const {error:consentError}=await supabase.from("profiles").update({cloud_ai_consent:true}).eq("id",userId);
    if(consentError){setAiBusy(false);setSmartError("Could not save your AI privacy consent. Please try again.");return;}
    const response=await fetch("/api/ai/parse-expense",{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
      body:JSON.stringify({text:ocrText,cloudProcessingConfirmed:true})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok){setSmartError(body.message||"AI extraction is unavailable. Use manual entry.");setAiBusy(false);return;}
    const draft=body.data;
    if(draft.intent!=="expense"){setSmartError("This looks like a repayment or unclear transaction, not a new expense. Please use the correct workflow.");setAiBusy(false);return;}
    if(draft.title)setTitle(draft.title);
    if(typeof draft.amount_minor==="number")setAmount((draft.amount_minor/100).toFixed(2));
    if(draft.category)setCategory(draft.category);
    if(draft.expense_date)setDate(draft.expense_date);
    setPaidBy(userId);
    setParticipants(members.map(m=>m.user_id));
    setEditingExpense(null);
    setShowSmartAdd(false);
    setShowForm(true);
    setNotice("AI prepared a draft. Review every field and participant before saving.");
    setAiBusy(false);
  }

  async function createInvite(e:FormEvent) {
    e.preventDefault();
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    setBusy(true);
    const response=await fetch(`/api/trips/${trip.id}/invitations`,{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
      body:JSON.stringify({email:inviteEmail})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Invitation could not be created.");
    else setInviteUrl(body.data.invitationUrl);
    setBusy(false);
  }

  async function submitPayment(e:FormEvent) {
    e.preventDefault();
    if(!supabase||!payDraft)return;
    setBusy(true);
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setBusy(false);setNotice("Your session expired. Please sign in again.");return;}
    const headers={"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`};
    const response=await fetch(`/api/trips/${trip.id}/settlements`,{
      method:"POST",headers,
      body:JSON.stringify({recipientId:payDraft.toUserId,amountMinor:payDraft.amountMinor,idempotencyKey:crypto.randomUUID()})
    }).catch(()=>null);
    const body=response?await response.json().catch(()=>({})):{};
    if(!response||!response.ok){setBusy(false);setNotice(body.message||"Repayment could not be recorded.");return;}
    let message="Repayment recorded. The recipient must confirm that they received it.";
    if(proofFile) {
      let uploaded:string|null=null;
      try {
        const image=await compressImage(proofFile,1600,0.82);
        const path=`${trip.id}/${userId}/${crypto.randomUUID()}.${imageExtension(image)}`;
        const {error:uploadError}=await supabase.storage.from("trip-receipts").upload(path,image,{contentType:image.type,upsert:false});
        if(uploadError)throw uploadError;
        uploaded=path;
        const attach=await fetch(`/api/settlements/${body.data.id}/proof`,{method:"POST",headers,body:JSON.stringify({proofPath:path})});
        if(!attach.ok)throw new Error("attach failed");
        message="Repayment recorded with your screenshot. The recipient must confirm receipt.";
      } catch {
        if(uploaded)await supabase.storage.from("trip-receipts").remove([uploaded]);
        message="Repayment recorded, but the screenshot could not be attached.";
      }
    }
    setPayDraft(null);setProofFile(null);setBusy(false);setNotice(message);
    await refresh();
  }

  async function changeCover(e:React.ChangeEvent<HTMLInputElement>) {
    const file=e.target.files?.[0];
    e.target.value="";
    if(!file||!supabase)return;
    setNotice("Uploading cover photo…");
    try {
      const previous=coverPhotoPath(trip);
      const path=await uploadCover(trip.id,file);
      const {error}=await supabase.from("trips").update({cover_image_path:path}).eq("id",trip.id);
      if(error){await supabase.storage.from("trip-covers").remove([path]);throw new Error("Only the trip creator can change the cover photo.");}
      if(previous)void supabase.storage.from("trip-covers").remove([previous]);
      onCoverChanged?.(path);
      setNotice("Cover photo updated.");
    } catch(error) {
      setNotice(error instanceof Error&&error.message?error.message:"The cover photo could not be updated.");
    }
  }

  async function respondToPayment(id:string,accept:boolean) {
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch(`/api/settlements/${id}/respond`,{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
      body:JSON.stringify({accept})
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||"Could not update this repayment.");
    else {setNotice(accept?"Payment confirmed. Balances have been updated.":"Payment rejected. Balances are unchanged.");await refresh();}
  }


  return <div className="workspace-page">
    <button className="back-link" onClick={onBack}><ArrowLeft size={16}/> All trips</button>
    {photoPath&&coverUrls[photoPath]&&<div className="trip-banner" role="img" aria-label={"Cover photo for "+trip.name} style={{backgroundImage:`url("${coverUrls[photoPath]}")`}}/>}
    <div className="trip-hero"><div><h1>{trip.name}</h1><p><MapPin size={14}/> {trip.destination} <span>·</span> <CalendarDays size={14}/> {new Date(trip.start_date).toLocaleDateString("en-IN",{day:"numeric",month:"short"})} – {new Date(trip.end_date).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})} <span className={"pill "+tripStatus}>{tripStatus}</span></p></div><div className="trip-actions"><button className="secondary-action" onClick={()=>{setShowSmartAdd(true);setReceiptFile(null);setOcrText("");setSmartError("");setAiConsent(false);}}><ScanText size={16}/> Scan receipt</button><button className="primary add-expense" disabled={ledgerLocked} onClick={()=>{setEditingExpense(null);setTitle("");setAmount("");setSplitMethod("equal");setSplitValues({});setParticipants(members.map(m=>m.user_id));setPaidBy(userId);setShowForm(true);}}><Plus size={16}/> Add expense</button><details className="more-menu"><summary className="secondary-action" aria-label="More actions"><MoreHorizontal size={16}/> More</summary><div className="more-list" onClick={e=>{(e.currentTarget.closest("details") as HTMLDetailsElement).open=false;}}>{canInvite&&<button onClick={()=>{setShowInvite(true);setInviteUrl("");}}><UserPlus size={16}/> Invite people</button>}<button disabled={exportBusy||loading} onClick={()=>void exportReport("pdf")}><FileDown size={16}/> Export PDF</button><button disabled={exportBusy||loading} onClick={()=>void exportReport("xlsx")}><FileSpreadsheet size={16}/> Export Excel</button>{isCreator&&<><hr/><button onClick={()=>coverInput.current?.click()}>Change cover photo</button>{tripStatus==="upcoming"&&<button onClick={()=>void changeTripStatus("active")}>Start trip</button>}{(tripStatus==="upcoming"||tripStatus==="active")&&<button onClick={()=>void changeTripStatus("completed")}>Mark trip completed</button>}{tripStatus==="completed"&&<><button onClick={()=>void changeTripStatus("active")}>Reopen trip</button><button onClick={()=>void changeTripStatus("archived")}>Archive trip</button></>}{tripStatus==="archived"&&<button onClick={()=>void changeTripStatus("completed")}>Unarchive trip</button>}<button onClick={()=>void toggleLedger()}>{ledgerLocked?"Unlock ledger":"Lock ledger"}</button></>}</div></details></div></div>
    {ledgerLocked&&<div className="notice ledger-notice">The expense ledger is locked by the trip creator. New expenses and financial edits are disabled.</div>}{notice && <div className="notice">{notice}<button onClick={()=>setNotice("")}><X size={15}/></button></div>}
    <div className="workspace-stats"><article><small>Total expenses</small><strong>{currency(total,trip.currency)}</strong><span>{expenses.filter(item=>item.status==="confirmed").length} confirmed · {expenses.filter(item=>item.status==="reversed").length} reversed</span></article><article><small>People</small><strong>{members.length}</strong><span>Active trip members</span></article><article><small>My net balance</small><strong className={(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)>=0?"positive":"negative"}>{currency(Number(balances.find(b=>b.user_id===userId)?.net_minor ?? 0),trip.currency)}</strong><span>{(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)>=0?"You are owed":"You owe the group"}</span></article></div>
    <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e=>void changeCover(e)}/>
    <nav className="trip-tabs" aria-label="Trip sections">{([["overview","Overview"],["balances","Settle up"],["members","Members"+(canApproveRequests&&pendingRequests.length?" ("+pendingRequests.length+")":"")],["receipts","Receipts"],["activity","Activity"],["assistant","Assistant"]] as const).map(([key,label])=><button key={key} className={tab===key?"active":""} aria-current={tab===key?"page":undefined} onClick={()=>setTab(key)}>{label}</button>)}</nav>
    <div className={"workspace-columns tab-"+tab}><section className="panel expense-panel" hidden={tab!=="overview"&&tab!=="expenses"}><div className="panel-head"><div><h2>Expense activity</h2><p>Confirmed expenses for this trip.</p></div><Receipt size={19}/></div>{loading?<div className="empty">Loading trip activity…</div>:expenses.length===0?<div className="empty"><div className="empty-icon"><Receipt/></div><h3>No expenses yet</h3><p>Add the first shared expense to start tracking the trip.</p><button className="primary" onClick={()=>setShowForm(true)}><Plus size={15}/> Add an expense</button></div>:<div className="expense-list">{expenses.map(exp=><article className="expense-row" key={exp.id}><div className="expense-category"><CircleDollarSign size={18}/></div><div className="expense-detail"><b>{exp.title}</b><small>{exp.category} · Paid by {nameOf(exp.paid_by)} · {new Date(exp.expense_date).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</small></div><strong>{currency(Number(exp.amount_minor),trip.currency)}</strong><span className={exp.status==="reversed"?"reversed-status":"confirmed"}>{exp.status==="reversed"?"Reversed":<><CheckCircle2 size={13}/> Confirmed</>}</span><div className="expense-actions">{<button onClick={()=>void openExpenseDetails(exp)}>Details</button>}{exp.receipt_path&&<button onClick={()=>void openReceipt(exp.receipt_path!)}>Receipt</button>}{exp.status==="confirmed"&&(exp.created_by===userId||canReviewExpenses)&&<button onClick={()=>void openEdit(exp)}>Edit</button>}{exp.status==="confirmed"&&canReviewExpenses&&<button onClick={()=>void reverseExpense(exp)}>Reverse</button>}</div></article>)}</div>}</section>
      <aside className="member-panel" hidden={tab!=="balances"&&tab!=="members"}><div className="balance-list" hidden={tab!=="balances"}><h3>Who owes what</h3>{members.map(m=>{const net=Number(balances.find(b=>b.user_id===m.user_id)?.net_minor??0);return <div className="balance-row" key={m.user_id}><div className="avatar">{nameOf(m.user_id).slice(0,1).toUpperCase()}</div><span>{nameOf(m.user_id)}{m.user_id===userId?" (you)":""}</span><strong className={net>0?"gets":net<0?"owes":"even"}>{net>0?"gets back "+currency(net,trip.currency):net<0?"owes "+currency(-net,trip.currency):"settled"}</strong></div>;})}</div><div className="settlement-plan" hidden={tab!=="balances"}><div className="plan-heading"><Wallet size={17}/><b>Suggested settlements</b></div>{suggestions.length===0?<p>Everyone is currently balanced. No transfers are suggested.</p>:suggestions.map((item,index)=><div className="suggestion-row" key={index}><div><b>{nameOf(item.fromUserId)}</b><small>pays</small><b>{nameOf(item.toUserId)}</b></div><strong>{currency(item.amountMinor,trip.currency)}</strong>{item.fromUserId===userId&&<button className="mini-action" onClick={()=>{setPayDraft(item);setProofFile(null);}}>I paid</button>}</div>)}<small className="plan-note">Suggestions are calculated from confirmed expenses and confirmed repayments. No payment is initiated automatically.</small></div>{pendingPayments.filter(p=>p.recipient_id===userId).length>0&&<div className="pending-payments" hidden={tab!=="balances"}><b>Payments awaiting your confirmation</b>{pendingPayments.filter(p=>p.recipient_id===userId).map(p=><div className="pending-row" key={p.id}><span>{nameOf(p.payer_id)} says they paid <strong>{currency(Number(p.amount_minor),trip.currency)}</strong>{p.proof_path&&<> · <button className="link-button" onClick={()=>void openReceipt(p.proof_path!)}>View screenshot</button></>}</span><div><button onClick={()=>void respondToPayment(p.id,true)}>Confirm</button><button onClick={()=>void respondToPayment(p.id,false)}>Reject</button></div></div>)}</div>}<div hidden={tab!=="members"}><div className="panel-head"><div><h2>Trip members</h2><p>People sharing this trip.</p></div>{isCreator&&<button className="secondary-action" onClick={()=>{setAdminTargetId("");setAdminDraft({isAdmin:false,manage_invitations:false,approve_requests:false,manage_members:false,review_expenses:false});setShowAdminManager(true);}}>Manage admins</button>}<Users size={19}/></div><div className="member-list">{members.map(m=><div className="member-row" key={m.user_id}><div className="avatar">{(m.profiles?.full_name || m.profiles?.email || "?").slice(0,1).toUpperCase()}</div><div><b>{m.profiles?.full_name || m.profiles?.email || "Trip member"}</b><small>{m.role}</small></div><span className="member-balance">{currency(Number(balances.find(b=>b.user_id===m.user_id)?.net_minor ?? 0),trip.currency)}</span>{canManageMembers&&m.role!=="creator"&&m.user_id!==userId&&<button className="member-remove" onClick={()=>void removeMember(m.user_id)}>Remove</button>}</div>)}</div>{canApproveRequests&&pendingRequests.length>0&&<div className="pending-requests"><b>Pending join requests ({pendingRequests.length})</b>{pendingRequests.map(m=><div className="pending-request" key={m.user_id}><span>{m.profiles?.full_name||m.profiles?.email||"New member"}</span><button onClick={()=>void reviewJoinRequest(m.user_id,true)}>Approve</button><button onClick={()=>void reviewJoinRequest(m.user_id,false)}>Reject</button></div>)}</div>}</div></aside>
    </div>
    <section className="panel budget-panel" hidden={tab!=="overview"}><div className="panel-head"><div><h2>Trip budget</h2><p>Planned spend versus confirmed expenses. This never changes settlement balances.</p></div>{isCreator&&<button className="secondary-action" onClick={()=>{setBudgetInput(budgetMinor==null?"":(budgetMinor/100).toFixed(2));setShowBudgetEditor(true);}}>{budgetMinor==null?"Set budget":"Edit budget"}</button>}</div>{budgetSummary.budgetMinor==null?<div className="budget-empty">No planned budget set for this trip.</div>:<><div className="budget-numbers"><div><small>Planned budget</small><b>{currency(budgetSummary.budgetMinor,trip.currency)}</b></div><div><small>Actual spend</small><b>{currency(budgetSummary.actualMinor,trip.currency)}</b></div><div><small>{budgetSummary.remainingMinor!>=0?"Remaining":"Over budget"}</small><b className={budgetSummary.isOverBudget?"negative":"positive"}>{currency(Math.abs(budgetSummary.remainingMinor!),trip.currency)}</b></div><div><small>Budget used</small><b>{budgetSummary.percentUsed!.toFixed(1)}%</b></div></div><div className="budget-track"><i className={budgetSummary.isOverBudget?"over":budgetSummary.isNearBudget?"near":""} style={{width:Math.min(100,budgetSummary.percentUsed!)+"%"}}/></div><div className={"budget-message "+(budgetSummary.isOverBudget?"over":budgetSummary.isNearBudget?"near":"")}>{budgetSummary.isOverBudget?"The trip is over its planned budget.":budgetSummary.isNearBudget?"The trip has used at least 80% of its planned budget.":"Spending is within the planned budget."}</div></>}</section>
    <section className="analytics-grid" hidden={tab!=="overview"}>
      <article className="panel analytics-panel"><div className="panel-head"><div><h2>Spending over time</h2><p>Confirmed spend by expense date.</p></div></div><ResponsiveContainer width="100%" height={220}><LineChart data={spendingOverTime}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={{fontSize:12}}/><YAxis tick={{fontSize:12}}/><Tooltip formatter={(value)=>currency(Number(value)*100,trip.currency)}/><Line type="monotone" dataKey="amount" stroke="#39866a" strokeWidth={2} dot={false}/></LineChart></ResponsiveContainer></article>
      <article className="panel analytics-panel"><div className="panel-head"><div><h2>Contribution by member</h2><p>Amount each member paid.</p></div></div><ResponsiveContainer width="100%" height={220}><BarChart data={memberContributions} layout="vertical" margin={{left:8,right:12}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number" tick={{fontSize:12}}/><YAxis type="category" dataKey="member" width={92} tick={{fontSize:12}}/><Tooltip formatter={(value)=>currency(Number(value)*100,trip.currency)}/><Bar dataKey="amount" fill="#6b91b9" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></article>
      <article className="panel analytics-panel"><div className="panel-head"><div><h2>Expense count by category</h2><p>Number of confirmed records.</p></div></div><ResponsiveContainer width="100%" height={220}><BarChart data={expenseCountsByCategory} margin={{left:0,right:12}}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="category" tick={{fontSize:12}}/><YAxis allowDecimals={false} tick={{fontSize:12}}/><Tooltip/><Bar dataKey="count" fill="#d4a064" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></article>
      <article className="panel analytics-panel"><div className="panel-head"><div><h2>Outstanding balance by member</h2><p>Positive means receivable; negative means payable.</p></div></div><ResponsiveContainer width="100%" height={220}><BarChart data={memberBalances} layout="vertical" margin={{left:8,right:12}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number" tick={{fontSize:12}}/><YAxis type="category" dataKey="member" width={92} tick={{fontSize:12}}/><Tooltip formatter={(value)=>currency(Math.abs(Number(value))*100,trip.currency)}/><Bar dataKey="balance" fill="#a58ac1" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></article>
    </section>
    {categoryTotals.length>0&&<section className="panel category-panel" hidden={tab!=="overview"}><div className="panel-head"><div><h2>Spending by category</h2><p>Breakdown of confirmed trip expenses.</p></div></div><div className="category-chart"><ResponsiveContainer width="100%" height={220}><PieChart><Pie data={categoryTotals} dataKey="value" nameKey="name" innerRadius={58} outerRadius={88} paddingAngle={3}>{categoryTotals.map((item,index)=><Cell key={item.name} fill={["#2f8b6c","#e4aa62","#6e8eb5","#a58ac1","#d17e76","#8aa39a"][index%6]}/>)}</Pie><Tooltip formatter={(value)=>currency(Number(value),trip.currency)}/></PieChart></ResponsiveContainer><div className="category-legend">{categoryTotals.map((item,index)=><div key={item.name}><i style={{background:["#2f8b6c","#e4aa62","#6e8eb5","#a58ac1","#d17e76","#8aa39a"][index%6]}}/><span>{item.name}</span><b>{currency(item.value,trip.currency)}</b></div>)}</div></div></section>}
    {tab==="activity"&&<ActivityFeed tripId={trip.id} nameOf={nameOf} format={minor=>currency(minor,trip.currency)}/>}
    {tab==="receipts"&&<ReceiptsGallery tripId={trip.id} expenses={expenses} nameOf={nameOf} format={minor=>currency(minor,trip.currency)}/>}
    {tab==="assistant"&&<TripAssistant tripId={trip.id} userId={userId} firstName={nameOf(userId).split(" ")[0]}/>}
    {payDraft&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setPayDraft(null)}}><section className="modal"><header><div><h2>Record repayment</h2><p>You paid {nameOf(payDraft.toUserId)} <b>{currency(payDraft.amountMinor,trip.currency)}</b>. They will be asked to confirm they received it.</p></div><button className="icon" onClick={()=>setPayDraft(null)} aria-label="Close"><X/></button></header><form onSubmit={submitPayment}><label><span>Payment screenshot <small>(optional)</small></span><input type="file" accept="image/*" onChange={e=>setProofFile(e.target.files?.[0]??null)}/></label><small className="form-hint">Attach a UPI or bank screenshot so they can check it. Only trip members can see it.</small><button className="primary full" disabled={busy}>{busy?"Recording…":"Record repayment"}</button></form></section></div>}
    {showSmartAdd&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowSmartAdd(false)}}><section className="modal smart-modal"><header><div><small>AI-ASSISTED EXPENSE CAPTURE</small><h2>Smart Add</h2><p>Read your receipt locally first. Cloud AI is optional and requires your approval.</p></div><button className="icon" onClick={()=>setShowSmartAdd(false)}><X/></button></header><label className="upload-drop"><FileUp size={24}/><b>{receiptFile?receiptFile.name:"Choose a receipt or payment screenshot"}</b><small>Image or PDF · Maximum 10 MB · English OCR</small><input type="file" accept="image/*,application/pdf" onChange={e=>{setReceiptFile(e.target.files?.[0]??null);setOcrText("");setSmartError("");}}/></label>{ocrBusy&&<div className="ocr-progress"><span>Reading locally… {ocrProgress}%</span><div><i style={{width:`${ocrProgress}%`}}/></div></div>}{!ocrText?<button className="primary full" disabled={!receiptFile||ocrBusy} onClick={()=>void runLocalOcr()}>{ocrBusy?"Reading receipt…":"Extract text on this device"}</button>:<><label>Recognized text <textarea rows={6} value={ocrText} onChange={e=>setOcrText(e.target.value)} /></label><div className="ai-consent"><label><input type="checkbox" checked={aiConsent} onChange={e=>setAiConsent(e.target.checked)}/><span>I agree to send this redacted receipt text to Google Gemini for extraction. I understand this is optional.</span></label><small><ShieldCheck size={13}/> Sensitive phone numbers, emails and account-like numbers are redacted before AI processing.</small></div><button className="primary full" disabled={!aiConsent||aiBusy} onClick={()=>void runAiExtraction()}><ScanText size={15}/>{aiBusy?"Preparing draft…":"Prepare expense draft with AI"}</button></>}{smartError&&<div className="notice">{smartError}</div>}<button className="text-button" onClick={()=>{setShowSmartAdd(false);setShowForm(true);setEditingExpense(null);}}>Enter expense manually instead <ArrowLeft size={14}/></button></section></div>}
    {showBudgetEditor&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowBudgetEditor(false)}}><section className="modal budget-modal"><header><div><small>TRIP PLANNING</small><h2>{budgetMinor==null?"Set trip budget":"Update trip budget"}</h2><p>Track planned spend separately from what members owe each other.</p></div><button className="icon" onClick={()=>setShowBudgetEditor(false)}><X/></button></header><form onSubmit={saveBudget}><label>Budget amount ({trip.currency})<input type="number" min="0" step="0.01" value={budgetInput} onChange={e=>setBudgetInput(e.target.value)} placeholder="e.g. 25000.00"/></label><small>Leave blank to remove the planned budget. Only the trip creator can change this value.</small><button className="primary full" disabled={budgetBusy}>{budgetBusy?"Saving budget…":"Save budget"}</button></form></section></div>}
    {showAdminManager&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdminManager(false)}}><section className="modal admin-modal"><header><div><small>TRIP ACCESS CONTROL</small><h2>Manage trip admins</h2><p>Only the trip creator can assign or revoke delegated admin access.</p></div><button className="icon" onClick={()=>setShowAdminManager(false)}><X/></button></header><form onSubmit={saveAdminPermissions}><label>Trip member<select required value={adminTargetId} onChange={e=>void loadAdminDraft(e.target.value)}><option value="">Select a member</option>{members.filter(m=>m.role!=="creator").map(m=><option key={m.user_id} value={m.user_id}>{m.profiles?.full_name||m.profiles?.email||m.user_id}</option>)}</select></label><label className="permission-toggle"><input type="checkbox" checked={adminDraft.isAdmin} onChange={e=>setAdminDraft(v=>({...v,isAdmin:e.target.checked}))}/><span><b>Assign trip admin</b><small>Grant delegated administrative access.</small></span></label>{adminDraft.isAdmin&&<div className="permission-list"><b>Delegated permissions</b>{([["manage_invitations","Manage invitations"],["approve_requests","Approve or reject join requests"],["manage_members","Remove trip members"],["review_expenses","Review disputes, edit others' expenses and reverse expenses"]] as const).map(([key,label])=><label className="permission-toggle" key={key}><input type="checkbox" checked={adminDraft[key]} onChange={e=>setAdminDraft(v=>({...v,[key]:e.target.checked}))}/><span>{label}</span></label>)}</div>}<button className="primary full" disabled={!adminTargetId||busy}>{busy?"Saving…":"Save admin permissions"}</button></form></section></div>}
    {showInvite&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowInvite(false)}}><section className="modal invite-modal"><header><div><small>GROW THE TRAVEL CREW</small><h2>Invite someone</h2><p>We'll create a secure, single-use link for this email address.</p></div><button className="icon" onClick={()=>setShowInvite(false)}><X/></button></header>{!inviteUrl?<form onSubmit={createInvite}><label>Email address<input required type="email" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="friend@example.com"/></label><button className="primary full" disabled={busy}>{busy?"Creating invite…":"Create invitation link"} <ArrowLeft size={15}/></button></form>:<div className="invite-success"><CheckCircle2/><b>Invitation link created</b><p>Share this link with {inviteEmail}. It expires in 7 days and can only be accepted by the invited email address.</p><div className="invite-link">{inviteUrl}</div><button className="primary full" onClick={()=>navigator.clipboard.writeText(inviteUrl)}><Copy size={15}/> Copy invitation link</button><button className="text-button" onClick={()=>{setInviteUrl("");setInviteEmail("");}}>Invite another person</button></div>}</section></div>}
    {selectedExpense&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedExpense(null)}}><section className="modal expense-detail-modal"><header><div><small>EXPENSE RECORD</small><h2>{selectedExpense.title}</h2><p>{currency(Number(selectedExpense.amount_minor),trip.currency)} · Paid by {nameOf(selectedExpense.paid_by)} · {new Date(selectedExpense.expense_date).toLocaleDateString("en-IN",{dateStyle:"medium"})}</p></div><button className="icon" onClick={()=>setSelectedExpense(null)}><X/></button></header>{detailsBusy?<div className="empty">Loading expense history…</div>:<><div className="expense-detail-section"><b>Current participant allocation</b>{detailSplits.map(row=><div className="history-split-row" key={row.user_id}><span>{nameOf(row.user_id)}</span><strong>{currency(Number(row.share_minor),trip.currency)}</strong></div>)}</div><div className="expense-detail-section"><b>Activity timeline ({expenseEvents.length})</b>{expenseEvents.length===0?<p>No activity events are available.</p>:expenseEvents.map(event=><article className="revision-card" key={event.id}><div><b>{event.event_type.replace("expense.","").replaceAll("_"," ")}</b><small>{new Date(event.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})} · {event.actor_id?nameOf(event.actor_id):"System"}</small></div>{event.metadata&&Object.keys(event.metadata).length>0&&<p>{JSON.stringify(event.metadata)}</p>}</article>)}</div><div className="expense-detail-section"><b>Previous versions ({expenseRevisions.length})</b>{expenseRevisions.length===0?<p>No previous versions have been recorded.</p>:expenseRevisions.map(revision=><article className="revision-card" key={revision.id}><div><b>{new Date(revision.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</b><small>Changed by {nameOf(revision.changed_by)}</small></div><p>{String(revision.previous_record.title??"Expense")} · {currency(Number(revision.previous_record.amount_minor??0),trip.currency)} · {String(revision.previous_record.status??"")}</p><details><summary>View previous participant split</summary>{revision.previous_splits.map((row,index)=><div className="history-split-row" key={revision.id+"-"+index}><span>{nameOf(row.user_id)}</span><strong>{currency(Number(row.share_minor),trip.currency)}</strong></div>)}</details></article>)}</div></>}</section></div>}
    {showForm&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="modal expense-modal"><header><div><small>RECORD A SHARED COST</small><h2>{editingExpense?"Edit expense":"Add an expense"}</h2><p>Choose who paid and who participated. Shares are calculated in paise.</p></div><button className="icon" onClick={()=>setShowForm(false)}><X/></button></header><form onSubmit={addExpense}>
      <label>What was it for?<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Dinner, petrol, hotel"/></label>
      <div className="form-row"><label>Amount ({trip.currency})<input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"/></label><label>Date<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></div>
      <label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option value="food">Food & dining</option><option value="transport">Transport</option><option value="stay">Accommodation</option><option value="activities">Activities</option><option value="shopping">Shopping</option><option value="other">Other</option></select></label>
      <label>Paid by<select value={paidBy} onChange={e=>setPaidBy(e.target.value)}>{members.map(m=><option key={m.user_id} value={m.user_id}>{nameOf(m.user_id)}</option>)}</select></label>
      {!editingExpense&&<label>Receipt attachment (optional)<input type="file" accept="image/*,application/pdf" onChange={e=>setReceiptFile(e.target.files?.[0]??null)}/></label>}
      <div className="participant-select"><div className="participant-head"><b>Who shared this expense?</b><small>{participants.length} of {members.length} selected</small></div><div className="participant-tools"><button type="button" onClick={()=>setParticipants(members.map(m=>m.user_id))}>Select all</button><button type="button" onClick={()=>setParticipants([])}>Clear all</button></div>{members.map(m=><label className="participant-option" key={m.user_id}><input type="checkbox" checked={participants.includes(m.user_id)} onChange={e=>setParticipants(current=>e.target.checked?[...current,m.user_id]:current.filter(id=>id!==m.user_id))}/><span>{nameOf(m.user_id)}</span></label>)}</div>
      <label>Split method<select value={splitMethod} onChange={e=>{setSplitMethod(e.target.value as typeof splitMethod);setSplitValues({});}}><option value="equal">Equal split</option><option value="exact">Exact amounts</option><option value="percentage">Percentage split</option><option value="shares">Share-based split</option></select></label>
      {splitMethod!=="equal"&&<div className="split-inputs"><b>{splitMethod==="exact"?"Amount per participant":splitMethod==="percentage"?"Percentage per participant":"Share units per participant"}</b>{participants.map(id=><label key={id}>{nameOf(id)}<input required type="text" inputMode={splitMethod==="shares"?"numeric":"decimal"} value={splitValues[id]??(splitMethod==="shares"?"1":splitMethod==="percentage"?(Math.floor(10000/Math.max(participants.length,1))+(participants.indexOf(id)===participants.length-1?10000-Math.floor(10000/Math.max(participants.length,1))*participants.length:0))/100+"":"")} onChange={e=>setSplitValues(current=>({...current,[id]:e.target.value}))} placeholder={splitMethod==="exact"?"0.00":splitMethod==="percentage"?"0.00":"1"}/></label>)}</div>}
      <div className="split-preview"><div><span>{splitMethod==="equal"?"Equal split":splitMethod==="exact"?"Exact amounts":splitMethod==="percentage"?"Percentage split":"Share-based split"}</span><b>{split.length?currency(split[0].shareMinor,trip.currency):"Check split inputs"}</b></div><small>{split.length?"Total allocated: "+currency(split.reduce((s,x)=>s+x.shareMinor,0),trip.currency):"Split must reconcile exactly with the expense total."}</small></div>
      <button className="primary full" disabled={busy||!split.length}>{busy?"Saving expense…":editingExpense?"Save changes":"Save confirmed expense"}</button>
    </form></section></div>}
  </div>;
}
