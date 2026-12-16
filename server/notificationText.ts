// Stored notification text is generic; add who did it and in which trip when we read it.
const ACTIONS: Record<string, string> = {
  "member.invited": "created a trip invitation.",
  "member.joined": "joined the trip.",
  "member.request_submitted": "asked to join the trip.",
  "member.request_approved": "approved a join request.",
  "member.request_rejected": "rejected a join request.",
  "member.removed": "removed a member from the trip.",
  "member.admin_permissions_updated": "changed a trip admin's permissions.",
  "member.admin_revoked": "removed a member's admin access.",
  "expense.created": "added an expense.",
  "expense.edited": "updated an expense.",
  "expense.reversed": "reversed an expense.",
  "settlement.recorded": "says they made a repayment. The receiver needs to confirm it.",
  "settlement.confirmed": "confirmed a repayment.",
  "settlement.rejected": "rejected a repayment.",
  "ledger.locked": "locked the expense ledger.",
  "ledger.unlocked": "unlocked the expense ledger.",
  "trip.completed": "marked the trip completed.",
  "trip.archived": "archived the trip."
};

export function describeNotification(item: { notification_type: string; title: string; message: string }, actor?: string | null, trip?: string | null) {
  const action = ACTIONS[item.notification_type];
  return {
    title: trip ? `${item.title} · ${trip}` : item.title,
    message: actor?.trim() && action ? `${actor.trim()} ${action}` : item.message
  };
}
