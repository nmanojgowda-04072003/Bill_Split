import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { z } from "zod";

export const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") ?? false, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false }));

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

app.use((_req, res) => res.status(404).json({ error: "NOT_FOUND", message: "The requested API route does not exist." }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  res.status(500).json({ error: "INTERNAL_ERROR", message: process.env.NODE_ENV === "production" ? "An unexpected error occurred." : message });
});
