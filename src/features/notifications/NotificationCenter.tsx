import { useEffect, useRef, useState } from "react";
import { useLive } from "../../lib/live";
import { keep } from "../../lib/cache";
import { Bell, CheckCheck, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import Button from "../../components/ui/Button";
import IconButton from "../../components/ui/IconButton";
import Badge from "../../components/ui/Badge";

type NotificationItem = {
  id:string; trip_id:string; notification_type:string; title:string; message:string;
  reference_type:string|null; reference_id:string|null; is_read:boolean; created_at:string;
};

export default function NotificationCenter({onOpenTrip}:{onOpenTrip:(tripId:string)=>void}) {
  const [items,setItems]=useState<NotificationItem[]>([]);
  const [unreadCount,setUnreadCount]=useState(0);
  const [open,setOpen]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");

  async function loadNotifications() {
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session)return;
    setLoading(true);setError("");
    try {
      const response=await fetch("/api/notifications",{headers:{Authorization:"Bearer "+session.access_token}});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)setError(body.message||"Notifications are unavailable.");
      else {setItems(keep<NotificationItem[]>(body.data??[]));setUnreadCount(Number(body.unreadCount??0));}
    } catch {
      setError("Could not connect to the notification service. Try again.");
    } finally {
      setLoading(false);
    }
  }

  // New activity arrives over the live connection; pop a system notification if allowed.
  const seen=useRef<Set<string>|null>(null);
  useLive(["notifications"],loadNotifications);
  useEffect(()=>{
    if(!items.length)return;
    if(seen.current&&"Notification" in window&&Notification.permission==="granted")
      for(const n of items)if(!n.is_read&&!seen.current.has(n.id)){try{new Notification(n.title,{body:n.message,icon:"/icon-192.png",tag:n.id});}catch{/* some mobile browsers only allow this from a service worker */}}
    seen.current=new Set(items.map(n=>n.id));
  },[items]);

  async function markRead(item:NotificationItem) {
    if(!supabase)return;
    if(!item.is_read) {
      const {data:{session}}=await supabase.auth.getSession();
      if(!session)return;
      const response=await fetch("/api/notifications/"+item.id+"/read",{
        method:"PATCH",headers:{Authorization:"Bearer "+session.access_token}
      });
      if(response.ok) {
        setItems(current=>current.map(row=>row.id===item.id?{...row,is_read:true}:row));
        setUnreadCount(count=>Math.max(0,count-1));
      }
    }
    setOpen(false);
    if(item.notification_type!=="member.request_rejected"&&item.notification_type!=="member.removed")onOpenTrip(item.trip_id);
  }

  async function markAllRead() {
    if(!supabase)return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session)return;
    const response=await fetch("/api/notifications/read-all",{
      method:"POST",headers:{Authorization:"Bearer "+session.access_token}
    });
    if(response.ok) {
      setItems(current=>current.map(item=>({...item,is_read:true})));
      setUnreadCount(0);
    } else setError("Notifications could not be marked as read.");
  }

  return <div className="notification-center">
    <IconButton className="icon notification-trigger" label={unreadCount?unreadCount+" unread notifications":"Notifications"} onClick={()=>{const next=!open;setOpen(next);if(next&&"Notification" in window&&Notification.permission==="default")void Notification.requestPermission();if(next)void loadNotifications();}} aria-label={unreadCount?unreadCount+" unread notifications":"Notifications"}>
      <Bell/>{unreadCount>0&&<Badge tone="danger" className="notification-count">{unreadCount>99?"99+":unreadCount}</Badge>}
    </IconButton>
    {open&&<><button className="notification-scrim" aria-label="Close notifications" onClick={()=>setOpen(false)}/><section className="notification-popover"><header><div><b>Notifications</b><small>{unreadCount} unread</small></div><div>{unreadCount>0&&<Button className="notification-mark-all" size="sm" variant="ghost" leadingIcon={<CheckCheck size={13}/>} onClick={()=>void markAllRead()}>Mark all read</Button>}<IconButton className="icon" onClick={()=>setOpen(false)} label="Close"><X size={16}/></IconButton></div></header>{error&&<p className="notification-error">{error}</p>}{loading&&!items.length?<div className="notification-empty">Loading notifications…</div>:items.length===0?<div className="notification-empty">You're all caught up.</div>:<div className="notification-list">{items.map(item=><button className={"notification-item "+(!item.is_read?"unread":"")} key={item.id} onClick={()=>void markRead(item)}><span className="notification-dot"/><span className="notification-copy"><b>{item.title}</b><small>{item.message}</small><time>{new Date(item.created_at).toLocaleString("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})}</time></span></button>)}</div>}</section></>}
  </div>;
}
