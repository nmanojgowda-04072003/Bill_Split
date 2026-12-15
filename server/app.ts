import express from "express";
import { createHash, randomBytes } from "node:crypto";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { suggestSettlements } from "./financial/settlement";

export const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") ?? false, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "tripsplit-api", timestamp: new Date().toISOString() });
});

const expenseSchema = z.object({
  title: z.string().trim().min(1).max(120),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  expenseDate: z.iso.datetime(),
  paidBy: z.uuid(),
  category: z.string().trim().max(40).default("other"),
  description: z.string().max(500).optional().nullable(),
  splitMethod: z.enum(["equal", "custom"]).default("equal"),
  splits: z.array(z.object({ userId: z.uuid(), shareMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) })).min(1).max(100),
  idempotencyKey: z.uuid().optional()
});

function getUserClient(token: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase server configuration is missing.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
}

async function requireUser(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.header("authorization");
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: "UNAUTHENTICATED", message: "Sign in to continue." });
  try {
    const client = getUserClient(token);
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: "INVALID_SESSION", message: "Your session is invalid or expired." });
    res.locals.user = data.user;
    res.locals.supabase = client;
    return next();
  } catch {
    return res.status(503).json({ error: "SERVICE_UNAVAILABLE", message: "Authentication service is temporarily unavailable." });
  }
}

app.get("/api/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "tripsplit-api", timestamp: new Date().toISOString() });
});

app.post("/api/validate/trip", (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(1).max(80),
    destination: z.string().trim().min(1).max(100),
    start_date: z.iso.date(),
    end_date: z.iso.date(),
    currency: z.string().length(3).default("INR")
  }).refine(v => v.end_date >= v.start_date, { message: "End date cannot be before start date.", path: ["end_date"] });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
  return res.status(200).json({ valid: true, data: parsed.data });
});

app.post("/api/trips/:tripId/expenses", requireUser, async (req, res) => {
  const tripId = z.uuid().safeParse(req.params.tripId);
  const parsed = expenseSchema.safeParse(req.body);
  if (!tripId.success || !parsed.success) {
    return res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.success ? "Invalid trip ID." : parsed.error.flatten() });
  }
  const input = parsed.data;
  if (input.splits.reduce((sum, split) => sum + split.shareMinor, 0) !== input.amountMinor) {
    return res.status(400).json({ error: "SPLIT_MISMATCH", message: "Participant shares must add up to the expense total." });
  }
  if (new Set(input.splits.map(split => split.userId)).size !== input.splits.length) {
    return res.status(400).json({ error: "DUPLICATE_PARTICIPANT", message: "Each participant can appear only once." });
  }
  const { data, error } = await res.locals.supabase.rpc("create_expense_with_splits", {
    p_trip_id: tripId.data,
    p_title: input.title,
    p_amount_minor: input.amountMinor,
    p_expense_date: input.expenseDate,
    p_paid_by: input.paidBy,
    p_created_by: res.locals.user.id,
    p_category: input.category,
    p_description: input.description ?? null,
    p_split_method: input.splitMethod,
    p_splits: input.splits.map(split => ({ user_id: split.userId, share_minor: split.shareMinor })),
    p_idempotency_key: input.idempotencyKey ?? null
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "23505" ? 409 : 400;
    return res.status(status).json({ error: "EXPENSE_CREATION_FAILED", message: error.message });
  }
  return res.status(201).json({ data });
});

app.get("/api/trips/:tripId/balances", requireUser, async (req, res) => {
  const tripId = z.uuid().safeParse(req.params.tripId);
  if (!tripId.success) return res.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid trip ID." });
  const { data, error } = await res.locals.supabase.rpc("get_trip_net_balances", { p_trip_id: tripId.data });
  if (error) return res.status(error.code === "42501" ? 403 : 400).json({ error: "BALANCE_QUERY_FAILED", message: error.message });
  return res.status(200).json({ data });
});




app.patch("/api/expenses/:expenseId", requireUser, async (req, res) => {
  const expenseId = z.uuid().safeParse(req.params.expenseId);
  const body = z.object({
    title: z.string().trim().min(1).max(120),
    amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    expenseDate: z.iso.datetime(),
    paidBy: z.uuid(),
    category: z.string().trim().max(40).default("other"),
    description: z.string().max(500).optional().nullable(),
    splitMethod: z.enum(["equal","custom"]).default("equal"),
    splits: z.array(z.object({userId:z.uuid(),shareMinor:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)})).min(1).max(100)
  }).safeParse(req.body);
  if(!expenseId.success||!body.success)return res.status(400).json({error:"VALIDATION_ERROR",message:"Invalid expense update."});
  if(body.data.splits.reduce((sum,item)=>sum+item.shareMinor,0)!==body.data.amountMinor)return res.status(400).json({error:"SPLIT_MISMATCH",message:"Participant shares must add up to the expense total."});
  if(new Set(body.data.splits.map(item=>item.userId)).size!==body.data.splits.length)return res.status(400).json({error:"DUPLICATE_PARTICIPANT",message:"Each participant can appear only once."});
  const {data,error}=await res.locals.supabase.rpc("edit_trip_expense",{
    p_expense_id:expenseId.data,p_title:body.data.title,p_amount_minor:body.data.amountMinor,
    p_expense_date:body.data.expenseDate,p_paid_by:body.data.paidBy,p_category:body.data.category,
    p_description:body.data.description??null,p_split_method:body.data.splitMethod,
    p_splits:body.data.splits.map(item=>({user_id:item.userId,share_minor:item.shareMinor}))
  });
  if(error)return res.status(error.code==="42501"?403:400).json({error:"EXPENSE_UPDATE_FAILED",message:error.message});
  return res.status(200).json({data});
});

app.post("/api/expenses/:expenseId/reverse", requireUser, async (req, res) => {
  const expenseId=z.uuid().safeParse(req.params.expenseId);
  const body=z.object({reason:z.string().trim().min(3).max(300)}).safeParse(req.body);
  if(!expenseId.success||!body.success)return res.status(400).json({error:"VALIDATION_ERROR",message:"Provide a valid expense and reversal reason."});
  const {data,error}=await res.locals.supabase.rpc("reverse_trip_expense",{p_expense_id:expenseId.data,p_reason:body.data.reason});
  if(error)return res.status(error.code==="42501"?403:400).json({error:"EXPENSE_REVERSAL_FAILED",message:error.message});
  return res.status(200).json({data});
});

app.post("/api/trips/:tripId/settlements", requireUser, async (req, res) => {
  const tripId = z.uuid().safeParse(req.params.tripId);
  const body = z.object({
    recipientId: z.uuid(),
    amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    note: z.string().max(300).optional(),
    idempotencyKey: z.uuid().optional()
  }).safeParse(req.body);
  if (!tripId.success || !body.success) return res.status(400).json({ error: "VALIDATION_ERROR", details: body.success ? "Invalid trip ID." : body.error.flatten() });
  const { data, error } = await res.locals.supabase.rpc("record_trip_settlement", {
    p_trip_id: tripId.data,
    p_recipient_id: body.data.recipientId,
    p_amount_minor: body.data.amountMinor,
    p_note: body.data.note ?? null,
    p_idempotency_key: body.data.idempotencyKey ?? null
  });
  if (error) return res.status(error.code === "42501" ? 403 : error.code === "23505" ? 409 : 400).json({ error: "SETTLEMENT_RECORD_FAILED", message: error.message });
  return res.status(201).json({ data });
});

app.post("/api/settlements/:settlementId/respond", requireUser, async (req, res) => {
  const settlementId = z.uuid().safeParse(req.params.settlementId);
  const body = z.object({ accept: z.boolean() }).safeParse(req.body);
  if (!settlementId.success || !body.success) return res.status(400).json({ error: "VALIDATION_ERROR", message: "A valid settlement ID and accept boolean are required." });
  const { data, error } = await res.locals.supabase.rpc("respond_to_settlement", {
    p_settlement_id: settlementId.data,
    p_accept: body.data.accept
  });
  if (error) return res.status(403).json({ error: "SETTLEMENT_RESPONSE_FAILED", message: error.message });
  return res.status(200).json({ data });
});


app.post("/api/trips/:tripId/invitations", requireUser, async (req, res) => {
  const tripId = z.uuid().safeParse(req.params.tripId);
  const body = z.object({ email: z.email().max(254) }).safeParse(req.body);
  if (!tripId.success || !body.success) return res.status(400).json({ error: "VALIDATION_ERROR", message: "Enter a valid invitation email address." });
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await res.locals.supabase.rpc("create_trip_invitation", {
    p_trip_id: tripId.data,
    p_email: body.data.email,
    p_token_hash: tokenHash,
    p_expires_at: expiresAt
  });
  if (error) return res.status(error.code === "42501" ? 403 : 400).json({ error: "INVITATION_CREATE_FAILED", message: error.message });
  const baseUrl = process.env.APP_BASE_URL ?? process.env.CLIENT_ORIGIN ?? "http://localhost:5173";
  return res.status(201).json({ data: { id: data.id, email: data.email, expiresAt, invitationUrl: `${baseUrl.replace(/\/$/, "")}/invite/${token}` } });
});

app.post("/api/invitations/accept", requireUser, async (req, res) => {
  const body = z.object({ token: z.string().min(40).max(100) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "VALIDATION_ERROR", message: "Invitation token is invalid." });
  const tokenHash = createHash("sha256").update(body.data.token).digest("hex");
  const { data, error } = await res.locals.supabase.rpc("accept_trip_invitation", { p_token_hash: tokenHash });
  if (error) return res.status(error.code === "42501" ? 403 : 400).json({ error: "INVITATION_ACCEPT_FAILED", message: error.message });
  return res.status(200).json({ data: { tripId: data } });
});

app.get("/api/trips/:tripId/settlement-suggestions", requireUser, async (req, res) => {
  const tripId = z.uuid().safeParse(req.params.tripId);
  if (!tripId.success) return res.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid trip ID." });
  const { data, error } = await res.locals.supabase.rpc("get_trip_net_balances", { p_trip_id: tripId.data });
  if (error) return res.status(error.code === "42501" ? 403 : 400).json({ error: "BALANCE_QUERY_FAILED", message: error.message });
  try {
    const balances = (data ?? []).map((item: { user_id: string; net_minor: string | number }) => ({
      userId: item.user_id,
      netMinor: Number(item.net_minor)
    }));
    const transfers = suggestSettlements(balances);
    return res.status(200).json({ data: transfers });
  } catch {
    return res.status(422).json({ error: "SETTLEMENT_RECONCILIATION_FAILED", message: "Balances could not be reconciled. No settlement was created." });
  }
});

app.use((_req, res) => res.status(404).json({ error: "NOT_FOUND", message: "The requested API route does not exist." }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  res.status(500).json({ error: "INTERNAL_ERROR", message: process.env.NODE_ENV === "production" ? "An unexpected error occurred." : message });
});
