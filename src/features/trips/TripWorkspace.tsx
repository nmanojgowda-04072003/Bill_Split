import Select from "../../components/Select";
import DateField from "../../components/DateField";
import { useEffect, useMemo, useRef, useState } from "react";
import { coverColor } from "./cover";
import type { FormEvent } from "react";
import { Trash2, Sparkles, Utensils, Car, BedDouble, Ticket, ShoppingBag, ArrowLeft, Home, Plus, Receipt, Users, Wallet, CalendarDays, MapPin, X, CheckCircle2, CircleDollarSign, UserPlus, Copy, ScanText, MoreHorizontal, Search, MoreVertical, SlidersHorizontal, Lock, ChevronDown, FileDown, FileSpreadsheet, Camera, Delete, Pencil, ArrowLeftRight } from "lucide-react";
import Toast from "../../components/Toast";
import Success from "../../components/Success";
import type { SuccessInfo } from "../../components/Success";
import { getPlace, mapsUrl } from "../../lib/location";
import type { Place } from "../../lib/location";
import ScanBill from "../receipts/ScanBill";
import DeleteTripModal from "./DeleteTripModal";
import { useLive } from "../../lib/live";
import { useSwipe } from "../../lib/swipe";
import { saveExpense } from "./saveExpense";
import type { CardDraft } from "../assistant/ExpenseCard";
import Skeleton from "../../components/Skeleton";
import { keep, readCache, writeCache } from "../../lib/cache";
import JoinRequests from "./JoinRequests";
import PaymentApprovals from "./PaymentApprovals";
import type { ReceiptDraft } from "../receipts/parse";
import { exportTripPdf, exportTripExcel } from "../reports/export";
import { supabase } from "../../lib/supabase";
import CategoryDonut from "../dashboard/CategoryDonut";
import SpendBars from "../dashboard/SpendBars";
import { calculateBudgetSummary } from "./budget";
import TripAssistant from "../assistant/TripAssistant";
import ReceiptsGallery from "../receipts/ReceiptsGallery";
import ActivityFeed from "../activity/ActivityFeed";

type Trip = { id: string; name: string; destination: string; start_date: string; end_date: string; currency: string; status: string; estimated_budget_minor?: number|null; description?:string|null; cover_image_path?:string|null };
type Member = { user_id: string; role: string; profiles?: { full_name: string; email: string; avatar_url?: string | null } | null };
type Expense = { id: string; title: string; category: string; amount_minor: number; expense_date: string; paid_by: string; created_by: string; split_method: "equal"|"exact"|"percentage"|"shares"|"custom"; receipt_path?: string | null; status: string; profiles?: { full_name: string } | null };
type ExpenseRevision = { id:string; changed_by:string; previous_record:Record<string,unknown>; previous_splits:Array<{user_id:string;share_minor:number;percentage_basis_points?:number|null;share_units?:number|null}>; created_at:string };
type ExpenseDetailSplit = { user_id:string; share_minor:number; percentage_basis_points?:number|null; share_units?:number|null };
type ExpenseAuditEvent = { id:string; event_type:string; actor_id:string|null; metadata:Record<string,unknown>; created_at:string };
type TransferTrip = {id:string;name:string;currency:string;status:string;ledger_locked:boolean};
type AdminPermissions = { can_manage_invitations:boolean; can_approve_requests:boolean; can_manage_members:boolean; can_review_expenses:boolean };
type AdminDraft = { isAdmin:boolean; manage_invitations:boolean; approve_requests:boolean; manage_members:boolean; review_expenses:boolean };

const currency = (minor: number, code: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(minor / 100);

function CategoryIcon({category}:{category:string}){
  const key=category.toLowerCase();
  const Icon=key==="food"?Utensils:key==="transport"||key==="travel"?Car:key==="stay"||key==="accommodation"||key==="hotel"?BedDouble:key==="activities"||key==="activity"||key==="entertainment"?Ticket:key==="shopping"?ShoppingBag:CircleDollarSign;
  return <Icon size={20}/>;
}

function Face({url,label}:{url?:string|null;label:string}){return <div className="avatar">{url?<img src={url} alt={label} loading="lazy"/>:label.slice(0,1).toUpperCase()}</div>;}
export default function TripWorkspace({ trip, userId, onBack, onEditTrip }: { trip: Trip; userId: string; onBack: () => void; onEditTrip:(trip:Trip)=>void }) {
  const [showDelete,setShowDelete]=useState(false);
  // what this trip looked like last time, shown while the fresh copy loads
  const [saved]=useState(()=>readCache<any>(userId,"trip:"+trip.id));
  const [members, setMembers] = useState<Member[]>(saved?.members ?? []);
  const [expenses, setExpenses] = useState<Expense[]>(saved?.expenses ?? []);
  const [balances, setBalances] = useState<Array<{user_id:string;net_minor:number}>>(saved?.balances ?? []);
  const [suggestions, setSuggestions] = useState<Array<{fromUserId:string;toUserId:string;amountMinor:number}>>(saved?.suggestions ?? []);
  const [pendingPayments, setPendingPayments] = useState<Array<{id:string;payer_id:string;recipient_id:string;amount_minor:number;recorded_at:string;}>>(saved?.pendingPayments ?? []);
  const [loading, setLoading] = useState(!saved);
  const [ledgerLocked, setLedgerLocked] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tab, setTab] = useState<"overview"|"expenses"|"balances"|"members"|"receipts"|"activity"|"assistant">(()=>(sessionStorage.getItem("tab:"+trip.id) as null|"overview"|"balances"|"members"|"receipts"|"activity")??"overview");
  useEffect(()=>{sessionStorage.setItem("tab:"+trip.id,tab);},[trip.id,tab]);
  const [tripName,setTripName]=useState(trip.name);
  const [tripStatus, setTripStatus] = useState(trip.status);
  const [budgetMinor,setBudgetMinor]=useState<number|null>(trip.estimated_budget_minor??null);
  const [budgetInput,setBudgetInput]=useState(trip.estimated_budget_minor==null?"":(trip.estimated_budget_minor/100).toFixed(2));
  const [showBudgetEditor,setShowBudgetEditor]=useState(false);
  const [budgetBusy,setBudgetBusy]=useState(false);
  const [budgetError,setBudgetError]=useState("");
  const [padMode,setPadMode]=useState<"pad"|"form">("pad");
  const tapPad=(key:string)=>{
    setAmount(prev=>{
      if(key==="back")return prev.slice(0,-1);
      if(key===".")return prev.includes(".")?prev:(prev||"0")+".";
      if(prev==="0")return key;
      const parts=prev.split(".");
      if(parts[1]&&parts[1].length>=2)return prev;
      return prev.length>=9?prev:prev+key;
    });
  };
  const [adminPermissions,setAdminPermissions]=useState<AdminPermissions|null>(null);
  const [pendingCount,setPendingCount]=useState(0);
  const [showAdminManager,setShowAdminManager]=useState(false);
  const [adminTargetId,setAdminTargetId]=useState("");
  const [adminDraft,setAdminDraft]=useState<AdminDraft>({isAdmin:false,manage_invitations:false,approve_requests:false,manage_members:false,review_expenses:false});
  const [showForm, setShowForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense|null>(null);
  const [selectedExpense, setSelectedExpense] = useState<Expense|null>(null);
  const [transferExpense,setTransferExpense]=useState<Expense|null>(null);
  const [transferTrips,setTransferTrips]=useState<TransferTrip[]>([]);
  const [transferDestination,setTransferDestination]=useState("");
  const [transferBusy,setTransferBusy]=useState(false);
  const [transferRequestKey,setTransferRequestKey]=useState("");
  const [expenseSearch,setExpenseSearch]=useState("");
  const [expenseCategoryFilter,setExpenseCategoryFilter]=useState("all");
  const [expenseStatusFilter,setExpenseStatusFilter]=useState("all");
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [openExpenseMenuId,setOpenExpenseMenuId]=useState<string|null>(null);
  const filterPopoverRef=useRef<HTMLDivElement>(null);
  const expenseMenuRef=useRef<HTMLDivElement>(null);
  const [detailSplits, setDetailSplits] = useState<ExpenseDetailSplit[]>([]);
  const [expenseRevisions, setExpenseRevisions] = useState<ExpenseRevision[]>([]);
  const [expenseEvents, setExpenseEvents] = useState<ExpenseAuditEvent[]>([]);
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showScan, setShowScan] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File|null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [joinUrl, setJoinUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [success, setSuccess] = useState<SuccessInfo|null>(null);
  const [place, setPlace] = useState<Place|null>(null);
  const [detailPlace, setDetailPlace] = useState<Place|null>(null);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [splitMethod, setSplitMethod] = useState<"equal"|"exact"|"percentage"|"shares">("equal");
  const [splitValues, setSplitValues] = useState<Record<string,string>>({});
  const [category, setCategory] = useState("food");
  const [paidBy, setPaidBy] = useState(userId);
  const [participants, setParticipants] = useState<string[]>([userId]);
  const [date, setDate] = useState(new Date().toISOString().slice(0,10));

  const nameOf = (id:string) => members.find(m=>m.user_id===id)?.profiles?.full_name || members.find(m=>m.user_id===id)?.profiles?.email || "Trip member";

  useEffect(()=>{
    if(!filtersOpen&&!openExpenseMenuId)return;
    const closeOverlays=(event:PointerEvent|KeyboardEvent)=>{
      if(event instanceof KeyboardEvent){if(event.key==="Escape"){setFiltersOpen(false);setOpenExpenseMenuId(null);}return;}
      const target=event.target;
      if(!(target instanceof Node))return;
      if(filtersOpen&&!filterPopoverRef.current?.contains(target))setFiltersOpen(false);
      if(openExpenseMenuId&&!expenseMenuRef.current?.contains(target))setOpenExpenseMenuId(null);
    };
    document.addEventListener("pointerdown",closeOverlays,true);
    document.addEventListener("keydown",closeOverlays);
    return ()=>{document.removeEventListener("pointerdown",closeOverlays,true);document.removeEventListener("keydown",closeOverlays);};
  },[filtersOpen,openExpenseMenuId]);

  useEffect(()=>{
    if(!moreOpen)return;
    const close=(e:Event)=>{if(e instanceof KeyboardEvent?e.key==="Escape":!(e.target as HTMLElement).closest(".bottom-nav"))setMoreOpen(false);};
    document.addEventListener("pointerdown",close,true);document.addEventListener("keydown",close);
    return ()=>{document.removeEventListener("pointerdown",close,true);document.removeEventListener("keydown",close);};
  },[moreOpen]);

  // Choosing a section brings its content into view; Overview and a newly opened trip start at the top.
  const [showAssistant,setShowAssistant]=useState(false);
  // on phones, swiping sideways moves between the screens in the same order as the bottom bar
  const swiped=useRef(0);
  useSwipe(step=>{
    const order=["overview","balances","members","receipts","activity"] as const;
    const next=order[order.indexOf(tab as typeof order[number])+step];
    if(!next||showAssistant)return;
    swiped.current=step;setMoreOpen(false);setTab(next);
  });
  const contentStart=useRef<HTMLDivElement>(null);
  const shownTab=useRef(tab);
  useEffect(()=>{window.scrollTo(0,0);},[trip.id]);
  useEffect(()=>{
    if(shownTab.current===tab)return;
    shownTab.current=tab;
    const step=swiped.current;swiped.current=0;
    if(step&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      // slide the new screen in from the side it was swiped from; fixed bars and popups stay still
      for(let el=contentStart.current?.nextElementSibling;el;el=el.nextElementSibling){
        if(getComputedStyle(el).position!=="fixed")el.animate?.([{transform:`translateX(${step*32}px)`,opacity:0},{transform:"none",opacity:1}],{duration:220,easing:"ease-out"});
      }
    }
    if(tab==="overview")window.scrollTo({top:0,behavior:"smooth"});
    else contentStart.current?.scrollIntoView({behavior:"smooth",block:"start"});
  },[tab]);

  // the assistant opens as a popup over the current section instead of being a section of its own
  function openSection(key:typeof tab){if(key==="assistant")setShowAssistant(true);else setTab(key);}

  async function refresh() {
    if (!supabase) return;
    const [memberResult, expenseResult, balanceResult, settlementResult, tripResult, permissionResult] = await Promise.all([
      supabase.from("trip_members").select("user_id,role,profiles(full_name,email,avatar_url)").eq("trip_id", trip.id).eq("status", "active"),
      supabase.from("expenses").select("id,title,category,amount_minor,expense_date,paid_by,created_by,split_method,receipt_path,status,profiles!expenses_paid_by_fkey(full_name)").eq("trip_id", trip.id).in("status", ["confirmed","reversed"]).order("expense_date", {ascending:false}).limit(500),
      supabase.rpc("get_trip_net_balances", {p_trip_id:trip.id}),
      supabase.from("settlements").select("id,payer_id,recipient_id,amount_minor,recorded_at").eq("trip_id",trip.id).eq("status","pending").order("recorded_at",{ascending:false}),
      supabase.from("trips").select("name,ledger_locked,estimated_budget_minor,status").eq("id",trip.id).single(),
      supabase.from("trip_admin_permissions").select("can_manage_invitations,can_approve_requests,can_manage_members,can_review_expenses").eq("trip_id",trip.id).eq("user_id",userId).maybeSingle()
    ]);
    if (memberResult.error) setNotice("Could not load trip members. Check the membership policies.");
    else {
      const loaded = (memberResult.data ?? []) as unknown as Member[];
      setMembers(keep(loaded));
      setParticipants(current => current.length ? current.filter(id => loaded.some(m => m.user_id === id)) : loaded.map(m => m.user_id));
    }
    if (expenseResult.error) setNotice("Could not load expenses. Please refresh and try again.");
    else setExpenses(keep((expenseResult.data ?? []) as unknown as Expense[]));
    if (balanceResult.error) setNotice("Could not calculate balances.");
    else setBalances(keep((balanceResult.data ?? []) as Array<{user_id:string;net_minor:number}>));
    if (settlementResult.error) setNotice("Could not load pending repayment requests.");
    else setPendingPayments(keep((settlementResult.data ?? []) as Array<{id:string;payer_id:string;recipient_id:string;amount_minor:number;recorded_at:string;}>));
    if (!tripResult.error) { setTripName(tripResult.data.name as string); setLedgerLocked(Boolean(tripResult.data.ledger_locked)); setTripStatus(tripResult.data.status as string); setBudgetMinor(tripResult.data.estimated_budget_minor==null?null:Number(tripResult.data.estimated_budget_minor)); }
    if (!permissionResult.error) setAdminPermissions(keep(permissionResult.data as AdminPermissions|null));
    setLoading(false);
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      const response = await fetch(`/api/trips/${trip.id}/settlement-suggestions`, {
        headers: { Authorization: `Bearer ${sessionData.session.access_token}` }
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setSuggestions(keep(body.data ?? []));
      else setNotice("Settlement suggestions are temporarily unavailable.");
    }
  }
  useLive(["expenses","settlements","trip_members","trips"], refresh, { tripId: trip.id });
  useEffect(()=>{if(!loading&&members.length)writeCache(userId,"trip:"+trip.id,{members,expenses,balances,suggestions,pendingPayments});},[loading,members,expenses,balances,suggestions,pendingPayments]);

  const filteredExpenses=useMemo(()=>{const q=expenseSearch.trim().toLowerCase();return expenses.filter(item=>{const matchesQuery=!q||[item.title,item.category,nameOf(item.paid_by),currency(Number(item.amount_minor),trip.currency),new Date(item.expense_date).toLocaleDateString("en-IN")].some(value=>String(value).toLowerCase().includes(q));const matchesCategory=expenseCategoryFilter==="all"||item.category.toLowerCase()===expenseCategoryFilter;const matchesStatus=expenseStatusFilter==="all"||item.status===expenseStatusFilter;return matchesQuery&&matchesCategory&&matchesStatus;});},[expenses,expenseSearch,expenseCategoryFilter,expenseStatusFilter,trip.currency,members]);
  const expenseCategories=useMemo(()=>[...new Set(expenses.map(item=>item.category.toLowerCase()))].sort(),[expenses]);
  const total = useMemo(() => expenses.filter(item=>item.status==="confirmed").reduce((sum, item) => sum + Number(item.amount_minor), 0), [expenses]);
  const budgetSummary=useMemo(()=>calculateBudgetSummary(budgetMinor,total),[budgetMinor,total]);
  const spendingOverTime=useMemo(()=>{
    const totals=new Map<string,number>();
    for(const item of expenses){if(item.status!=="confirmed")continue;const key=item.expense_date.slice(0,10);totals.set(key,(totals.get(key)??0)+Number(item.amount_minor)/100);}
    return [...totals.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date,amount])=>({date:new Date(date+"T00:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short"}),amount}));
  },[expenses]);
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of expenses) if(item.status==="confirmed") totals.set(item.category, (totals.get(item.category) ?? 0) + Number(item.amount_minor));
    return [...totals.entries()].map(([name, value]) => ({ name, value }));
  }, [expenses]);
  const currentRole=members.find(m=>m.user_id===userId)?.role??"member";
  const isCreator=currentRole==="creator";
  const canInvite=isCreator||Boolean(adminPermissions?.can_manage_invitations);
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

  async function beginExpenseTransfer(expense:Expense) {
    if(!supabase)return;
    setTransferExpense(expense);setTransferTrips([]);setTransferDestination("");setTransferRequestKey(crypto.randomUUID());setNotice("");
    const {data,error}=await supabase.from("trips").select("id,name,currency,status,ledger_locked").neq("id",trip.id).order("created_at",{ascending:false});
    if(error){setTransferExpense(null);setNotice("Available destination trips could not be loaded.");return;}
    setTransferTrips((data??[]) as TransferTrip[]);
  }

  async function submitExpenseTransfer(e:FormEvent) {
    e.preventDefault();
    if(!supabase||!transferExpense||!transferDestination)return;
    setTransferBusy(true);setNotice("");
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setTransferBusy(false);setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch(`/api/expenses/${transferExpense.id}/transfer`,{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
      body:JSON.stringify({destinationTripId:transferDestination,idempotencyKey:transferRequestKey})
    }).catch(()=>null);
    const body=response?await response.json().catch(()=>({})):({});
    setTransferBusy(false);
    if(!response||!response.ok){setNotice(body.message||"Expense could not be transferred. No changes were made.");return;}
    const destination=transferTrips.find(item=>item.id===transferDestination);
    setTransferExpense(null);setSelectedExpense(null);
    setSuccess({title:"Expense moved successfully",message:`${transferExpense.title} · ${currency(Number(transferExpense.amount_minor),trip.currency)} moved from ${trip.name} to ${destination?.name??"the destination trip"}.`});
    await refresh();
  }

  async function openExpenseDetails(expense:Expense) {
    if(!supabase)return;
    setSelectedExpense(expense);setDetailsBusy(true);setDetailSplits([]);setExpenseRevisions([]);setExpenseEvents([]);setDetailPlace(null);
    void supabase.from("expense_locations").select("latitude,longitude,accuracy_m").eq("expense_id",expense.id).maybeSingle().then(({data})=>setDetailPlace(data as Place|null));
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

  async function saveBudget(e:FormEvent) {
    e.preventDefault();
    if(!supabase)return;
    setBudgetError("");
    const parsed=budgetInput.trim()===""?null:Number(budgetInput);
    if(parsed!==null&&(!Number.isFinite(parsed)||parsed<0||!Number.isSafeInteger(Math.round(parsed*100)))) {
      setBudgetError("Enter a valid non-negative budget amount.");
      return;
    }
    const nextBudget=parsed===null?null:Math.round(parsed*100);
    setBudgetBusy(true);
    const {data,error}=await supabase.from("trips")
      .update({estimated_budget_minor:nextBudget})
      .eq("id",trip.id)
      .select("estimated_budget_minor")
      .maybeSingle();
    if(error||!data){setBudgetError(error?.message||"Budget could not be saved. Only the trip creator can change it.");}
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
    const saved = await saveExpense({
      tripId: trip.id, userId, expenseId: editingExpense?.id, file: receiptFile, place,
      body: { title, amountMinor: totalMinor, expenseDate: new Date(date + "T12:00:00").toISOString(), paidBy, category, splitMethod, splits: split, idempotencyKey: crypto.randomUUID() }
    });
    if (!saved.ok) setNotice(saved.message ?? "Expense could not be saved.");
    else {
      setSuccess({
        title: editingExpense ? "Expense updated" : "Split done!",
        message: `${title.trim()} · ${currency(split.reduce((sum,item)=>sum+item.shareMinor,0),trip.currency)}, paid by ${nameOf(paidBy)}`,
        rows: split.map(item=>({label:nameOf(item.userId),value:currency(item.shareMinor,trip.currency)}))
      });
      if (saved.message) setNotice(saved.message);
      setPlace(null);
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

  function onScanDraft(draft:ReceiptDraft,file:File,where:Place|null){
    setPlace(where);
    setEditingExpense(null);
    setTitle(draft.title);setAmount(draft.amount);setCategory(draft.category||"other");
    setDate(draft.date||new Date().toISOString().slice(0,10));
    setPaidBy(userId);setParticipants(members.map(m=>m.user_id));setSplitMethod("equal");setSplitValues({});
    setReceiptFile(file);setPadMode("form");setShowScan(false);setShowForm(true);
    const missing=[!draft.title&&"name",!draft.amount&&"amount"].filter(Boolean);
    setNotice(missing.length?`We read your bill but couldn't find the ${missing.join(" and ")}. Please fill that in.`:(draft.source==="ai"?"AI filled this in from your bill. Please check it, then save.":"We filled this in from your bill. Please check it, then save."));
  }


  async function joinLinkCall(method:"POST"|"DELETE") {
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setNotice("Your session expired. Please sign in again.");return;}
    setBusy(true);
    const response=await fetch(`/api/trips/${trip.id}/join-link`,{method,headers:{Authorization:`Bearer ${session.access_token}`}});
    const body=await response.json().catch(()=>({}));
    if(!response.ok)setNotice(body.message||(response.status===429?"Too many tries. Wait a minute, then try again.":`Join link could not be updated (server error ${response.status}). Check that the server is running.`));
    else if(method==="POST")setJoinUrl(body.data.joinUrl);
    else setJoinUrl("");
    setBusy(false);
  }
  async function copyJoin(){await navigator.clipboard.writeText(joinUrl);setCopied(true);setTimeout(()=>setCopied(false),1800);}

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

  const [receiving,setReceiving]=useState<{fromUserId:string;max:number;amount:string}|null>(null);
  async function markReceived(e:FormEvent){
    e.preventDefault();
    if(!supabase||!receiving||busy)return;
    const minor=Math.round(Number(receiving.amount)*100);
    if(!(minor>0)||minor>receiving.max){setNotice(`Enter an amount up to ${currency(receiving.max,trip.currency)}.`);return;}
    setBusy(true);
    const {error}=await supabase.rpc("record_received_payment",{p_trip_id:trip.id,p_payer_id:receiving.fromUserId,p_amount_minor:minor,p_idempotency_key:crypto.randomUUID()});
    setBusy(false);
    if(error){setNotice(error.message.includes("LEDGER_LOCKED")?"This trip is locked, so payments can't be recorded.":error.message.includes("EXCEEDS")?"That is more than what is still owed. Refresh and try again.":"Could not mark this as paid. Please try again.");return;}
    setSuccess({title:"Marked as paid",message:`${currency(minor,trip.currency)} received from ${nameOf(receiving.fromUserId)}.`});
    setReceiving(null);
    await refresh();
  }
  function onChatEdit(draft:CardDraft){
    setShowAssistant(false);setPlace(draft.place??null);setEditingExpense(null);
    setTitle(draft.title);setAmount(draft.amount);setCategory(draft.category);setDate(draft.date);
    setPaidBy(draft.paidBy);setParticipants(draft.participants);setSplitMethod("equal");setSplitValues({});
    setReceiptFile(draft.file??null);setPadMode("form");setShowForm(true);
  }
  async function submitPayment(item:{toUserId:string;amountMinor:number}) {
    if(!supabase)return;
    setBusy(true);
    const {data:{session}}=await supabase.auth.getSession();
    if(!session){setBusy(false);setNotice("Your session expired. Please sign in again.");return;}
    const response=await fetch(`/api/trips/${trip.id}/settlements`,{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
      body:JSON.stringify({recipientId:item.toUserId,amountMinor:item.amountMinor,idempotencyKey:crypto.randomUUID()})
    }).catch(()=>null);
    const body=response?await response.json().catch(()=>({})):{};
    setBusy(false);
    if(!response||!response.ok){setNotice(body.message||"Repayment could not be recorded.");return;}
    setSuccess({title:"Payment sent for confirmation",message:`${currency(item.amountMinor,trip.currency)} to ${nameOf(item.toUserId)}. Balances update once they confirm they received it.`});
    await refresh();
  }

  function openAddExpense() {setReceiptFile(null);setPlace(null);setEditingExpense(null);setTitle("");setAmount("");setSplitMethod("equal");setSplitValues({});setParticipants(members.map(m=>m.user_id));setPaidBy(userId);setShowForm(true);}



  return <div className="workspace-page">
    <button className="back-link" onClick={onBack}><ArrowLeft size={16}/> All trips</button>
    <div className={"trip-hero cover-"+coverColor(trip)}><div><h1>{tripName}</h1><p><MapPin size={14}/> {trip.destination} <span>·</span> <CalendarDays size={14}/> {new Date(trip.start_date).toLocaleDateString("en-IN",{day:"numeric",month:"short"})} – {new Date(trip.end_date).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})} <span className={"pill "+tripStatus}>{tripStatus}</span></p></div><div className="trip-actions"><button className="primary add-expense" disabled={ledgerLocked} onClick={openAddExpense}><Plus size={16}/> Add expense</button><details className="more-menu"><summary className="secondary-action" aria-label="More actions"><MoreHorizontal size={16}/> More</summary><div className="more-list" onClick={e=>{(e.currentTarget.closest("details") as HTMLDetailsElement).open=false;}}>{canInvite&&<button onClick={()=>{setShowInvite(true);setInviteUrl("");}}><UserPlus size={16}/> Invite people</button>}{isCreator&&<button onClick={()=>onEditTrip(trip)}><Pencil size={16}/> Edit trip details</button>}<button disabled={exportBusy||loading} onClick={()=>void exportReport("pdf")}><FileDown size={16}/> Export PDF</button><button disabled={exportBusy||loading} onClick={()=>void exportReport("xlsx")}><FileSpreadsheet size={16}/> Export Excel</button>{isCreator&&<><hr/>{tripStatus==="upcoming"&&<button onClick={()=>void changeTripStatus("active")}><CheckCircle2 size={15}/>Start trip</button>}{(tripStatus==="upcoming"||tripStatus==="active")&&<button onClick={()=>void changeTripStatus("completed")}><CheckCircle2 size={15}/>Mark trip completed</button>}{tripStatus==="completed"&&<><button onClick={()=>void changeTripStatus("active")}><ArrowLeftRight size={15}/>Reopen trip</button><button onClick={()=>void changeTripStatus("archived")}><Delete size={15}/>Archive trip</button></>}{tripStatus==="archived"&&<button onClick={()=>void changeTripStatus("completed")}><ArrowLeftRight size={15}/>Unarchive trip</button>}<button onClick={()=>void toggleLedger()}><Lock size={15}/>{ledgerLocked?"Unlock ledger":"Lock ledger"}</button></>}{isCreator&&<button className="danger-item" onClick={()=>setShowDelete(true)}><Trash2 size={15}/>Delete trip</button>}</div></details></div></div>
    {ledgerLocked&&<div className="notice ledger-notice">The expense ledger is locked by the trip creator. New expenses and financial edits are disabled.</div>}<Toast message={notice} onClose={()=>setNotice("")}/><Success info={success} onClose={()=>setSuccess(null)}/>
    <PaymentApprovals userId={userId} tripId={trip.id} version={pendingPayments.map(p=>p.id).join()} onChanged={()=>void refresh()}/><JoinRequests tripId={trip.id} onCount={setPendingCount} onReviewed={()=>void refresh()}/>
    <div className="workspace-stats"><article><small>Total expenses</small><strong>{currency(total,trip.currency)}</strong><span>{expenses.filter(item=>item.status==="confirmed").length} confirmed · {expenses.filter(item=>item.status==="reversed").length} reversed</span></article><article><small>People</small><strong>{members.length}</strong><span>Active trip members</span></article><article><small>{(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)>0?"You should receive":(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)<0?"You owe":"Your balance"}</small><strong className={(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)>=0?"positive":"negative"}>{currency(Math.abs(Number(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)),trip.currency)}</strong><span>{Number(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)>0?"From the group":Number(balances.find(b=>b.user_id===userId)?.net_minor ?? 0)<0?"To the group":"All settled"}</span></article></div>
    <div className="quick-actions" hidden={tab!=="overview"&&tab!=="expenses"}><button disabled={ledgerLocked} onClick={()=>setShowScan(true)}><i><ScanText/></i>Scan bill</button><button onClick={()=>setTab("balances")}><i><Wallet/></i>Settle up</button><button onClick={()=>setTab("receipts")}><i><Receipt/></i>Receipts</button>{canInvite?<button onClick={()=>{setShowInvite(true);setInviteUrl("");}}><i><UserPlus/></i>Invite</button>:null}<button onClick={()=>setShowAssistant(true)}><i><Sparkles/></i>Ask AI</button></div>
    <div ref={contentStart} className="tab-anchor"/>
    <nav className="trip-tabs" aria-label="Trip sections">{([["overview","Overview"],["balances","Settle up"],["members","Members"+(pendingCount?" ("+pendingCount+")":"")],["receipts","Receipts"],["activity","Activity"]] as const).map(([key,label])=><button key={key} className={tab===key?"active":""} aria-current={tab===key?"page":undefined} onClick={()=>openSection(key)}>{label}</button>)}</nav>
    <div className={"workspace-columns tab-"+tab}><section className="panel expense-panel" hidden={tab!=="overview"&&tab!=="expenses"}><div className="panel-head"><div><h2>Expense activity</h2><p>Find and manage trip expenses.</p></div><Receipt size={19}/></div><div className="expense-toolbar"><label className="expense-search"><Search size={17}/><input type="search" value={expenseSearch} onChange={e=>setExpenseSearch(e.target.value)} placeholder="Search expenses or payer…"/></label><div className="expense-filter-popover" ref={filterPopoverRef}><button type="button" className={"expense-filter-toggle"+(filtersOpen?" active":"")} aria-expanded={filtersOpen} aria-controls="expense-filter-panel" onClick={()=>setFiltersOpen(value=>!value)}><SlidersHorizontal size={16}/> Filters{(expenseCategoryFilter!=="all"||expenseStatusFilter!=="all")&&<span className="expense-filter-count">•</span>}<ChevronDown size={15}/></button>{filtersOpen&&<div className="expense-filter-panel" id="expense-filter-panel"><label><span>Category</span><select value={expenseCategoryFilter} onChange={e=>setExpenseCategoryFilter(e.target.value)}><option value="all">All categories</option>{expenseCategories.map(value=><option key={value} value={value}>{value.charAt(0).toUpperCase()+value.slice(1)}</option>)}</select></label><label><span>Status</span><select value={expenseStatusFilter} onChange={e=>setExpenseStatusFilter(e.target.value)}><option value="all">All statuses</option><option value="confirmed">Confirmed</option><option value="reversed">Reversed</option></select></label><button type="button" className="clear-expense-filters" onClick={()=>{setExpenseCategoryFilter("all");setExpenseStatusFilter("all");}}>Reset filters</button></div>}</div></div><small className="expense-result-count">Showing {filteredExpenses.length} of {expenses.length} expenses</small>{loading?<Skeleton label="Loading trip activity" />:expenses.length===0?<div className="empty"><div className="empty-icon"><Receipt/></div><h3>No expenses yet</h3><p>Add the first shared expense to start tracking the trip.</p><button className="primary" onClick={()=>setShowForm(true)}><Plus size={15}/> Add an expense</button></div>:<div className="expense-list">{filteredExpenses.length===0?<div className="expense-no-results">No expenses match your search or filters.</div>:filteredExpenses.map(exp=><article className="expense-row" key={exp.id}><div className="expense-category" data-cat={exp.category.toLowerCase()}><CategoryIcon category={exp.category}/></div><div className="expense-detail"><b>{exp.title}</b><small>{exp.category} · Paid by {nameOf(exp.paid_by)} · {new Date(exp.expense_date).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</small></div><strong>{currency(Number(exp.amount_minor),trip.currency)}</strong><span className={exp.status==="reversed"?"reversed-status":"confirmed"}>{exp.status==="reversed"?"Reversed":<><CheckCircle2 size={13}/> Confirmed</>}</span><div className="expense-actions"><button className="expense-primary-action" onClick={()=>void openExpenseDetails(exp)}>Details</button><div className="expense-more-wrap" ref={openExpenseMenuId===exp.id?expenseMenuRef:null}><button className="expense-more-trigger" aria-label={`More actions for ${exp.title}`} aria-expanded={openExpenseMenuId===exp.id} onClick={()=>setOpenExpenseMenuId(current=>current===exp.id?null:exp.id)}><MoreVertical size={18}/></button>{openExpenseMenuId===exp.id&&<div className="expense-more-menu" role="menu">{exp.receipt_path&&<button role="menuitem" onClick={()=>{setOpenExpenseMenuId(null);void openReceipt(exp.receipt_path!);}}><Receipt size={14}/>View receipt</button>}{exp.status==="confirmed"&&(exp.created_by===userId||canReviewExpenses)&&<button role="menuitem" onClick={()=>{setOpenExpenseMenuId(null);void openEdit(exp);}}><Pencil size={14}/>Edit expense</button>}{exp.status==="confirmed"&&(isCreator||exp.created_by===userId||canReviewExpenses)&&<button role="menuitem" onClick={()=>{setOpenExpenseMenuId(null);void beginExpenseTransfer(exp);}}><ArrowLeftRight size={14}/> Move to another trip</button>}{exp.status==="confirmed"&&canReviewExpenses&&<button role="menuitem" className="danger" onClick={()=>{setOpenExpenseMenuId(null);void reverseExpense(exp);}}><Trash2 size={14}/>Reverse expense</button>}</div>}</div></div></article>)}</div>}</section>
      <aside className="member-panel" hidden={tab!=="balances"&&tab!=="members"}><div className="balance-list" hidden={tab!=="balances"}>{(()=>{const mine=Number(balances.find(b=>b.user_id===userId)?.net_minor??0);return <div className={"my-balance "+(mine>0?"gets":mine<0?"owes":"even")}><Face url={members.find(m=>m.user_id===userId)?.profiles?.avatar_url} label={nameOf(userId)}/><div><small>{mine>0?"You should receive":mine<0?"You owe":"You are all settled"}</small><b>{currency(Math.abs(mine),trip.currency)}</b></div></div>;})()}<h3>Everyone</h3>{members.map(m=>{const net=Number(balances.find(b=>b.user_id===m.user_id)?.net_minor??0),me=m.user_id===userId;return <div className="balance-row" key={m.user_id}><Face url={m.profiles?.avatar_url} label={nameOf(m.user_id)}/><span>{nameOf(m.user_id)}{me?" (you)":""}</span><strong className={net>0?"gets":net<0?"owes":"even"}>{net>0?(me?"You should receive ":"Should receive ")+currency(net,trip.currency):net<0?(me?"You owe ":"Owes ")+currency(-net,trip.currency):"Settled"}</strong></div>;})}</div><div className="settlement-plan" hidden={tab!=="balances"}><div className="plan-heading"><Wallet size={17}/><b>Suggested settlements</b>{suggestions.length>0&&<em>{suggestions.length} {suggestions.length===1?"payment":"payments"}</em>}</div>{pendingPayments.map(p=><article className="pay-card held" key={p.id}><div className="held-row"><strong>{currency(Number(p.amount_minor),trip.currency)}</strong><em>On hold</em></div><p>{p.payer_id===userId?"You":nameOf(p.payer_id)} sent this to {p.recipient_id===userId?"you":nameOf(p.recipient_id)}. {p.payer_id===userId?"Do not pay it again.":p.recipient_id===userId?"Confirm it once you get the money.":"Waiting for confirmation."}</p></article>)}{suggestions.length===0?pendingPayments.length>0?null:<div className="settled-all"><CheckCircle2 size={28}/><b>All settled up</b><p>Nobody needs to pay anything right now.</p></div>:suggestions.map((item,index)=>{const mine=item.fromUserId===userId,toMe=item.toUserId===userId;const person=(id:string)=><div className="pay-person"><Face url={members.find(m=>m.user_id===id)?.profiles?.avatar_url} label={nameOf(id)}/><span>{id===userId?"You":nameOf(id)}</span></div>;return <article className={"pay-card"+(mine?" owe":toMe?" get":"")} key={index}><div className="pay-flow">{person(item.fromUserId)}<div className="pay-mid"><strong>{currency(item.amountMinor,trip.currency)}</strong><i/><small>{mine?"you pay":toMe?"pays you":"pays"}</small></div>{person(item.toUserId)}</div>{mine&&<button className="primary full" disabled={busy} onClick={()=>void submitPayment(item)}>I have paid this</button>}{toMe&&<button className="primary full" disabled={busy} onClick={()=>setReceiving({fromUserId:item.fromUserId,max:item.amountMinor,amount:(item.amountMinor/100).toFixed(2)})}>I got the money</button>}</article>;})}<small className="plan-note">Suggestions are calculated from confirmed expenses and confirmed repayments. No payment is initiated automatically.</small></div><div hidden={tab!=="members"}><div className="panel-head"><div><h2>Trip members</h2><p>People sharing this trip.</p></div>{isCreator&&<button className="secondary-action" onClick={()=>{setAdminTargetId("");setAdminDraft({isAdmin:false,manage_invitations:false,approve_requests:false,manage_members:false,review_expenses:false});setShowAdminManager(true);}}>Manage admins</button>}<Users size={19}/></div>{canInvite?<button className="primary full add-people" onClick={()=>{setShowInvite(true);setInviteUrl("");setJoinUrl("");}}><UserPlus size={17}/> Add people</button>:<p className="add-people-hint">Only the trip creator or an admin can add people. Ask them to share the join link.</p>}<div className="member-list">{members.map(m=><div className="member-row" key={m.user_id}><Face url={m.profiles?.avatar_url} label={m.profiles?.full_name || m.profiles?.email || "?"}/><div><b>{m.profiles?.full_name || m.profiles?.email || "Trip member"}</b><small>{m.role}</small></div><span className="member-balance">{currency(Number(balances.find(b=>b.user_id===m.user_id)?.net_minor ?? 0),trip.currency)}</span>{canManageMembers&&m.role!=="creator"&&m.user_id!==userId&&<button className="member-remove" onClick={()=>void removeMember(m.user_id)}>Remove</button>}</div>)}</div></div></aside>
    </div>
    <section className="panel budget-panel" hidden={tab!=="overview"}><div className="panel-head"><div><h2>Trip budget</h2><p>Planned spend versus confirmed expenses. This never changes settlement balances.</p></div>{isCreator&&<button className="secondary-action" onClick={()=>{setBudgetInput(budgetMinor==null?"":(budgetMinor/100).toFixed(2));setShowBudgetEditor(true);}}>{budgetMinor==null?"Set budget":"Edit budget"}</button>}</div>{budgetSummary.budgetMinor==null?<div className="budget-empty">No planned budget set for this trip.</div>:<><div className="budget-numbers"><div><small>Planned budget</small><b>{currency(budgetSummary.budgetMinor,trip.currency)}</b></div><div><small>Actual spend</small><b>{currency(budgetSummary.actualMinor,trip.currency)}</b></div><div><small>{budgetSummary.remainingMinor!>=0?"Remaining":"Over budget"}</small><b className={budgetSummary.isOverBudget?"negative":"positive"}>{currency(Math.abs(budgetSummary.remainingMinor!),trip.currency)}</b></div><div><small>Budget used</small><b>{budgetSummary.percentUsed!.toFixed(1)}%</b></div></div><div className="budget-track"><i className={budgetSummary.isOverBudget?"over":budgetSummary.isNearBudget?"near":""} style={{width:Math.min(100,budgetSummary.percentUsed!)+"%"}}/></div><div className={"budget-message "+(budgetSummary.isOverBudget?"over":budgetSummary.isNearBudget?"near":"")}>{budgetSummary.isOverBudget?"The trip is over its planned budget.":budgetSummary.isNearBudget?"The trip has used at least 80% of its planned budget.":"Spending is within the planned budget."}</div></>}</section>
    <section className="analytics-grid" hidden={tab!=="overview"}>
      <article className="panel analytics-panel"><div className="panel-head"><div><h2>Spending over time</h2><p>Confirmed spend by expense date.</p></div></div><SpendBars data={spendingOverTime} format={value=>currency(Math.round(value*100),trip.currency)}/></article>
    </section>
    {categoryTotals.length>0&&<section className="panel category-panel" hidden={tab!=="overview"}><div className="panel-head"><div><h2>Spending by category</h2><p>Breakdown of confirmed trip expenses.</p></div></div><CategoryDonut slices={categoryTotals} total={currency(total,trip.currency)} format={value=>currency(value,trip.currency)}/></section>}
    <section className="danger-zone" hidden={tab!=="overview"&&tab!=="members"}>{isCreator?<><button type="button" className="delete-trip-btn" onClick={()=>setShowDelete(true)}><Trash2 size={18}/> Delete trip</button><small>Removes the trip and everything in it for everyone.</small></>:<small>Only the person who created this trip ({members.find(m=>m.role==="creator")?.profiles?.full_name||"the creator"}) can delete it.</small>}</section>
    {!showAssistant&&<button type="button" className="ai-fab" onClick={()=>{setMoreOpen(false);openSection("assistant");}} aria-label="Ask AI" title="Ask AI"><Sparkles/></button>}
    <nav className="bottom-nav" aria-label="Trip">{moreOpen&&<div className="bn-more" onClick={()=>setMoreOpen(false)}>{([["receipts","Receipts"],["activity","Activity"],["assistant","Assistant"]] as const).map(([key,label])=><button key={key} onClick={()=>openSection(key)}>{label}</button>)}</div>}<button className={tab==="overview"?"active":""} onClick={()=>{setTab("overview");setMoreOpen(false);}}><Home/>Overview</button><button className={tab==="balances"?"active":""} onClick={()=>{setTab("balances");setMoreOpen(false);}}><Wallet/>Settle up</button><button className="bn-add" disabled={ledgerLocked} onClick={openAddExpense} aria-label="Add expense"><Plus/></button><button className={tab==="members"?"active":""} onClick={()=>{setTab("members");setMoreOpen(false);}}><Users/>Members</button><button className={["receipts","activity"].includes(tab)?"active":""} onClick={()=>setMoreOpen(v=>!v)} aria-expanded={moreOpen}><MoreHorizontal/>More</button></nav>
    {tab==="activity"&&<ActivityFeed tripId={trip.id} nameOf={nameOf} format={minor=>currency(minor,trip.currency)}/>}
    {tab==="receipts"&&<ReceiptsGallery expenses={expenses} format={minor=>currency(minor,trip.currency)}/>}
    {showAssistant&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAssistant(false)}}><section className="modal assistant-modal" role="dialog" aria-label="Trip assistant"><header><div><h2>Ask AI</h2></div><button type="button" className="icon" onClick={()=>setShowAssistant(false)} aria-label="Close"><X/></button></header><TripAssistant tripId={trip.id} userId={userId} firstName={nameOf(userId).split(" ")[0]} currency={trip.currency} members={members.map(m=>({id:m.user_id,name:m.profiles?.full_name||m.profiles?.email||"Member"}))} locked={ledgerLocked} onSaved={()=>void refresh()} onEdit={onChatEdit}/></section></div>}
    {showDelete&&<DeleteTripModal tripId={trip.id} tripName={trip.name} onClose={()=>setShowDelete(false)} onDeleted={onBack}/>}
    {receiving&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setReceiving(null)}}><form className="modal receive-modal" role="dialog" aria-label="Mark as paid" onSubmit={markReceived}><header><div><h2>Got money from {nameOf(receiving.fromUserId)}?</h2><p>Only confirm money you really received. Change the amount if it was part payment.</p></div><button type="button" className="icon" onClick={()=>setReceiving(null)} aria-label="Close"><X/></button></header><label>Amount received ({trip.currency})<input inputMode="decimal" value={receiving.amount} onChange={e=>setReceiving({...receiving,amount:e.target.value.replace(/[^\d.]/g,"")})}/></label><button className="primary full" disabled={busy}>{busy?"Saving…":"Yes, mark as paid"}</button></form></div>}
    {showScan&&<ScanBill userId={userId} onClose={()=>setShowScan(false)} onDraft={onScanDraft}/>}
    {showBudgetEditor&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowBudgetEditor(false)}}><section className="modal budget-modal"><header><div><small>TRIP PLANNING</small><h2>{budgetMinor==null?"Set trip budget":"Update trip budget"}</h2><p>Track planned spend separately from what members owe each other.</p></div><button className="icon" onClick={()=>setShowBudgetEditor(false)} aria-label="Close"><X/></button></header><form onSubmit={saveBudget}>{budgetError&&<div className="notice">{budgetError}</div>}<label>Budget amount ({trip.currency})<input type="number" min="0" step="0.01" value={budgetInput} onChange={e=>setBudgetInput(e.target.value)} placeholder="e.g. 25000.00"/></label><small>Leave blank to remove the planned budget. Only the trip creator can change this value.</small><div className="form-row" style={{marginTop:12}}><button type="button" className="secondary-action" onClick={()=>setShowBudgetEditor(false)}>Cancel</button><button className="primary full" disabled={budgetBusy}>{budgetBusy?"Saving budget…":"Save budget"}</button></div></form></section></div>}
    {showAdminManager&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdminManager(false)}}><section className="modal admin-modal"><header><div><small>TRIP ACCESS CONTROL</small><h2>Manage trip admins</h2><p>Only the trip creator can assign or revoke delegated admin access.</p></div><button className="icon" onClick={()=>setShowAdminManager(false)} aria-label="Close"><X/></button></header><form onSubmit={saveAdminPermissions}><label>Trip member<Select required value={adminTargetId} onChange={e=>void loadAdminDraft(e.target.value)}><option value="">Select a member</option>{members.filter(m=>m.role!=="creator").map(m=><option key={m.user_id} value={m.user_id}>{m.profiles?.full_name||m.profiles?.email||m.user_id}</option>)}</Select></label><label className="permission-toggle"><input type="checkbox" checked={adminDraft.isAdmin} onChange={e=>setAdminDraft(v=>({...v,isAdmin:e.target.checked}))}/><span><b>Assign trip admin</b><small>Grant delegated administrative access.</small></span></label>{adminDraft.isAdmin&&<div className="permission-list"><b>Delegated permissions</b>{([["manage_invitations","Manage invitations"],["approve_requests","Approve or reject join requests"],["manage_members","Remove trip members"],["review_expenses","Review disputes, edit others' expenses and reverse expenses"]] as const).map(([key,label])=><label className="permission-toggle" key={key}><input type="checkbox" checked={adminDraft[key]} onChange={e=>setAdminDraft(v=>({...v,[key]:e.target.checked}))}/><span>{label}</span></label>)}</div>}<button className="primary full" disabled={!adminTargetId||busy}>{busy?"Saving…":"Save admin permissions"}</button></form></section></div>}
    {showInvite&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowInvite(false)}}><section className="modal invite-modal"><header><div><small>GROW THE TRAVEL CREW</small><h2>Invite people</h2><p>Share one link with the whole group, or invite a single email.</p></div><button className="icon" onClick={()=>setShowInvite(false)}><X/></button></header><div className="join-link-box"><div><b>Anyone with the link</b><small>Everyone who opens it can ask to join. You approve each person before they get access.</small></div>{!joinUrl?<button className="primary full" disabled={busy} onClick={()=>void joinLinkCall("POST")}>{busy?"Creating…":"Create shareable link"}</button>:<><div className="invite-link">{joinUrl}</div><div className="join-link-actions"><button className="primary" onClick={()=>void copyJoin()}><Copy size={15}/> {copied?"Copied!":"Copy link"}</button>{typeof navigator!=="undefined"&&"share" in navigator&&<button className="secondary-action" onClick={()=>void navigator.share({title:"Join "+trip.name+" on TripSplit",url:joinUrl}).catch(()=>{})}>Share…</button>}<button className="text-button" onClick={()=>void joinLinkCall("DELETE")}>Turn off link</button></div></>}</div><div className="or-divider"><span>or invite by email</span></div>{!inviteUrl?<form onSubmit={createInvite}><label>Email address<input required type="email" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="friend@example.com"/></label><button className="primary full" disabled={busy}>{busy?"Creating invite…":"Create invitation link"} <ArrowLeft size={15}/></button></form>:<div className="invite-success"><CheckCircle2/><b>Invitation link created</b><p>Share this link with {inviteEmail}. It expires in 7 days and can only be accepted by the invited email address.</p><div className="invite-link">{inviteUrl}</div><button className="primary full" onClick={()=>navigator.clipboard.writeText(inviteUrl)}><Copy size={15}/> Copy invitation link</button><button className="text-button" onClick={()=>{setInviteUrl("");setInviteEmail("");}}>Invite another person</button></div>}</section></div>}
    {transferExpense&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!transferBusy)setTransferExpense(null)}}><section className="modal" role="dialog" aria-label="Move expense to another trip"><header><div><small>EXPENSE TRANSFER</small><h2>Move to another trip</h2><p>This removes the expense from {trip.name} and adds it to the selected trip.</p></div><button type="button" className="icon" onClick={()=>setTransferExpense(null)} disabled={transferBusy} aria-label="Close"><X/></button></header><div className="expense-detail-section"><b>{transferExpense.title}</b><p>{currency(Number(transferExpense.amount_minor),trip.currency)} · Paid by {nameOf(transferExpense.paid_by)}</p><small>Participant allocations and payer will be preserved. Transfers with receipts, settlement history, missing members, locked ledgers or different currencies are currently blocked for safety.</small></div><form onSubmit={submitExpenseTransfer}><label>Destination trip<select required value={transferDestination} onChange={e=>setTransferDestination(e.target.value)}><option value="">Choose a trip</option>{transferTrips.map(item=><option key={item.id} value={item.id}>{item.name} · {item.currency}{item.status==="archived"?" · Archived":item.ledger_locked?" · Locked":""}</option>)}</select></label>{transferDestination&&<div className="notice">The server will re-check your permissions, membership, currency, ledger status and repayment history before moving anything.</div>}<div className="form-row"><button type="button" className="secondary-action" disabled={transferBusy} onClick={()=>setTransferExpense(null)}>Cancel</button><button className="primary full" disabled={transferBusy||!transferDestination}>{transferBusy?"Moving expense…":"Confirm move"}</button></div></form></section></div>}
    {selectedExpense&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedExpense(null)}}><section className="modal expense-detail-modal"><header><div><small>EXPENSE RECORD</small><h2>{selectedExpense.title}</h2><p>{currency(Number(selectedExpense.amount_minor),trip.currency)} · Paid by {nameOf(selectedExpense.paid_by)} · {new Date(selectedExpense.expense_date).toLocaleDateString("en-IN",{dateStyle:"medium"})}</p></div><div className="expense-detail-header-actions">{selectedExpense.receipt_path&&<button type="button" className="secondary-action expense-detail-receipt" onClick={()=>void openReceipt(selectedExpense.receipt_path!)}><Receipt size={16}/> Receipt</button>}<button className="icon" onClick={()=>setSelectedExpense(null)} aria-label="Close"><X/></button></div></header>{detailsBusy?<Skeleton rows={2} label="Loading expense history" />:<>{detailPlace&&<a className="place-card" href={mapsUrl(detailPlace)} target="_blank" rel="noreferrer"><i><MapPin size={18}/></i><span><b>Added from this location</b><small>{detailPlace.latitude.toFixed(5)}, {detailPlace.longitude.toFixed(5)} · within {detailPlace.accuracy_m} m</small></span><em>Open map</em></a>}<div className="expense-detail-section"><b>Current participant allocation</b>{detailSplits.map(row=><div className="history-split-row" key={row.user_id}><span>{nameOf(row.user_id)}</span><strong>{currency(Number(row.share_minor),trip.currency)}</strong></div>)}</div><div className="expense-detail-section"><b>Activity timeline ({expenseEvents.length})</b>{expenseEvents.length===0?<p>No activity events are available.</p>:expenseEvents.map(event=><article className="revision-card" key={event.id}><div><b>{event.event_type.replace("expense.","").replaceAll("_"," ")}</b><small>{new Date(event.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})} · {event.actor_id?nameOf(event.actor_id):"System"}</small></div>{event.metadata&&typeof event.metadata.amount_minor==="number"&&<p>{currency(Number(event.metadata.amount_minor),String(event.metadata.currency||trip.currency))}</p>}</article>)}</div><div className="expense-detail-section"><b>Previous versions ({expenseRevisions.length})</b>{expenseRevisions.length===0?<p>No previous versions have been recorded.</p>:expenseRevisions.map(revision=><article className="revision-card" key={revision.id}><div><b>{new Date(revision.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</b><small>Changed by {nameOf(revision.changed_by)}</small></div><p>{String(revision.previous_record.title??"Expense")} · {currency(Number(revision.previous_record.amount_minor??0),trip.currency)} · {String(revision.previous_record.status??"")}</p><details><summary>View previous participant split</summary>{revision.previous_splits.map((row,index)=><div className="history-split-row" key={revision.id+"-"+index}><span>{nameOf(row.user_id)}</span><strong>{currency(Number(row.share_minor),trip.currency)}</strong></div>)}</details></article>)}</div></>}</section></div>}
    {showForm&&<div className="backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="modal expense-modal"><header><div><small>RECORD A SHARED COST</small><h2>{editingExpense?"Edit expense":"Add an expense"}</h2><p>Choose who paid and who participated. Shares are calculated in {trip.currency==="INR"?"paise":"minor units"}.</p></div><button className="icon" onClick={()=>setShowForm(false)} aria-label="Close"><X/></button></header>
      {!editingExpense&&<div className="pad-switch" role="tablist"><button type="button" role="tab" aria-selected={padMode==="pad"} className={padMode==="pad"?"active":""} onClick={()=>setPadMode("pad")}>Quick Pad</button><button type="button" role="tab" aria-selected={padMode==="form"} className={padMode==="form"?"active":""} onClick={()=>setPadMode("form")}>Full Details</button></div>}
      {!editingExpense&&padMode==="pad"?<div className="fintech-pad">
        <div className="pad-amount"><span>{trip.currency==="INR"?"₹":trip.currency+" "}</span><strong>{amount||"0"}</strong></div>
        <div className="pad-grid">{["1","2","3","4","5","6","7","8","9",".","0","back"].map(k=><button type="button" key={k} className="pad-key" onClick={()=>tapPad(k)} aria-label={k==="back"?"Backspace":k}>{k==="back"?<Delete size={20}/>:k}</button>)}</div>
        <div className="pad-actions">
          <button type="button" className="secondary-action" onClick={()=>setPadMode("form")} disabled={!amount||Number(amount)<=0}>Continue</button>
          <button type="button" className="pad-scan-btn" title="Scan a bill" aria-label="Scan a bill" onClick={()=>{setShowForm(false);setShowScan(true);}}><Camera size={22}/></button>
          <button type="button" className="primary" onClick={()=>setPadMode("form")}>Split & Save</button>
        </div>
      </div>:<form onSubmit={addExpense}>
      <label>What was it for?<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Dinner, petrol, hotel"/></label>
      <div className="form-row"><label>Amount ({trip.currency})<input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"/></label><label>Date<DateField required value={date} onChange={e=>setDate(e.target.value)}/></label></div>
      <label>Category<Select title="Category" value={category} onChange={e=>setCategory(e.target.value)}><option value="food">Food & dining</option><option value="transport">Transport</option><option value="stay">Accommodation</option><option value="activities">Activities</option><option value="shopping">Shopping</option><option value="other">Other</option></Select></label>
      <label>Paid by<Select title="Who paid?" value={paidBy} onChange={e=>setPaidBy(e.target.value)}>{members.map(m=><option key={m.user_id} value={m.user_id}>{nameOf(m.user_id)}</option>)}</Select></label>
      {!editingExpense&&receiptFile&&<div className="place-chip"><Receipt size={15}/> Bill attached. It's saved only when you save this expense.<button type="button" onClick={()=>{setReceiptFile(null);setPlace(null);}}>Remove</button></div>}{!editingExpense&&!receiptFile&&<label>Receipt attachment (optional)<input type="file" accept="image/*,application/pdf" onChange={e=>{const f=e.target.files?.[0]??null;setReceiptFile(f);if(f)void getPlace().then(setPlace);else setPlace(null);}}/></label>}{!editingExpense&&place&&<div className="place-chip"><MapPin size={15}/> Location will be saved<button type="button" onClick={()=>setPlace(null)}>Remove</button></div>}
      <div className="participant-select"><div className="participant-head"><b>Who shared this expense?</b><small>{participants.length} of {members.length} selected</small></div><div className="participant-tools"><button type="button" onClick={()=>setParticipants(members.map(m=>m.user_id))}>Select all</button><button type="button" onClick={()=>setParticipants([])}>Clear all</button></div>{members.map(m=><label className="participant-option" key={m.user_id}><input type="checkbox" checked={participants.includes(m.user_id)} onChange={e=>setParticipants(current=>e.target.checked?[...current,m.user_id]:current.filter(id=>id!==m.user_id))}/><span>{nameOf(m.user_id)}</span></label>)}</div>
      <label>Split method<Select title="How to split" value={splitMethod} onChange={e=>{setSplitMethod(e.target.value as typeof splitMethod);setSplitValues({});}}><option value="equal">Equal split</option><option value="exact">Exact amounts</option><option value="percentage">Percentage split</option><option value="shares">Share-based split</option></Select></label>
      {splitMethod!=="equal"&&<div className="split-inputs"><b>{splitMethod==="exact"?"Amount per participant":splitMethod==="percentage"?"Percentage per participant":"Share units per participant"}</b>{participants.map(id=><label key={id}>{nameOf(id)}<input required type="text" inputMode={splitMethod==="shares"?"numeric":"decimal"} value={splitValues[id]??(splitMethod==="shares"?"1":splitMethod==="percentage"?(Math.floor(10000/Math.max(participants.length,1))+(participants.indexOf(id)===participants.length-1?10000-Math.floor(10000/Math.max(participants.length,1))*participants.length:0))/100+"":"")} onChange={e=>setSplitValues(current=>({...current,[id]:e.target.value}))} placeholder={splitMethod==="exact"?"0.00":splitMethod==="percentage"?"0.00":"1"}/></label>)}</div>}
      <div className="split-preview"><div><span>{splitMethod==="equal"?"Equal split":splitMethod==="exact"?"Exact amounts":splitMethod==="percentage"?"Percentage split":"Share-based split"}</span><b>{split.length?currency(split[0].shareMinor,trip.currency):"Check split inputs"}</b></div><small>{split.length?"Total allocated: "+currency(split.reduce((s,x)=>s+x.shareMinor,0),trip.currency):"Split must reconcile exactly with the expense total."}</small></div>
      <button className="primary full" disabled={busy||!split.length}>{busy?"Saving expense…":editingExpense?"Save changes":"Save confirmed expense"}</button>
    </form>}</section></div>}
  </div>;
}
