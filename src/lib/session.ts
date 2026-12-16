import { supabase } from "./supabase";

/** Sign out on this device even if the server can't be reached or the session is already gone. */
export async function signOut() {
  if (!supabase) return;
  sessionStorage.removeItem("pendingJoin");
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: "local" });
}

/** The server rejected our token: get a fresh one, and if that fails go back to the sign-in screen. */
export async function recoverOrSignOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.refreshSession();
  // a network problem is not an expired session, so don't throw the user out for it
  if (error && error.name !== "AuthRetryableFetchError") await signOut();
}
