import { supabase } from "../../lib/supabase";
import type { Place } from "../../lib/location";

export type ExpenseBody = {
  title: string; amountMinor: number; expenseDate: string; paidBy: string; category: string;
  splitMethod: "equal" | "exact" | "percentage" | "shares";
  splits: Array<{ userId: string; shareMinor?: number; basisPoints?: number; shareUnits?: number }>;
  idempotencyKey: string;
};

// The one way an expense is saved, used by the form and the chat: receipt upload, server checks, location.
export async function saveExpense({ tripId, userId, expenseId, body, file, place }: {
  tripId: string; userId: string; expenseId?: string; body: ExpenseBody; file?: File | null; place?: Place | null;
}): Promise<{ ok: boolean; message?: string }> {
  if (!supabase) return { ok: false, message: "Not connected." };
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false, message: "Your session expired. Please sign in again." };

  let receiptPath: string | null = null;
  if (!expenseId && file) {
    const extension = file.name.split(".").pop()?.toLowerCase() || "bin";
    receiptPath = tripId + "/" + userId + "/" + crypto.randomUUID() + "." + extension;
    const { error } = await supabase.storage.from("trip-receipts").upload(receiptPath, file, { contentType: file.type, upsert: false });
    if (error) return { ok: false, message: "Receipt upload failed. The expense was not saved. You can retry or continue without the receipt." };
  }

  const response = await fetch(expenseId ? "/api/expenses/" + expenseId : "/api/trips/" + tripId + "/expenses", {
    method: expenseId ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
    body: JSON.stringify({ ...body, receiptPath })
  }).catch(() => null);
  if (!response) return { ok: false, message: "The server could not be reached. Check your connection before retrying." };
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (receiptPath) await supabase.storage.from("trip-receipts").remove([receiptPath]);
    return { ok: false, message: result.message || "Expense could not be saved. Your data has not been confirmed." };
  }
  const newId = result.data?.id ?? (typeof result.data === "string" ? result.data : null);
  if (!expenseId && place && newId) {
    const { error } = await supabase.from("expense_locations").insert({ expense_id: newId, trip_id: tripId, user_id: userId, ...place });
    if (error) return { ok: true, message: "Expense saved, but the location couldn't be saved." };
  }
  return { ok: true };
}
