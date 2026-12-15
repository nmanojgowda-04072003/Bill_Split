# TripSplit

AI-assisted collaborative group travel expense management.

## Product baseline
Implementation follows TripSplit PRD v2.0: React + TypeScript + Vite, Node.js + Express, Supabase PostgreSQL/Auth/Storage, Gemini API (server-only), browser-local Tesseract OCR, and Vercel deployment.

## Current implementation
- Responsive TripSplit sign-in / registration experience.
- Authenticated overview dashboard and trip creation flow.
- Supabase browser client using publishable key only.
- Initial relational schema for profiles, trips, memberships, expenses, splits, settlements, invitations, and activity.
- RLS policies and a follow-up migration that avoids recursive membership-policy evaluation.
- Express API foundation, health endpoint, validation endpoint, and Vercel serverless entry.
- Integer-minor-unit expense splitting, zero-sum balance primitives, and deterministic settlement suggestions with tests.
- Authenticated repayment recording, recipient confirmation/rejection, and overpayment prevention.
- Secure email-bound invitation links with hashed, expiring tokens.
- Browser-local image/PDF OCR with sensitive-text redaction and consent-gated Gemini extraction drafts.
- Private Supabase receipt storage with member-scoped access and short-lived signed URLs.
- PDF and Excel expense exports, category spending visualization, and creator-controlled ledger locking.
- Creator-delegated trip-admin permissions for invitations, join approvals, member removal, and expense review.
- Planned trip budgets with actual spend, remaining amount, percentage used, and near/over-budget indicators.
- Analytics for spending trends, member contributions, category counts, and outstanding balances.
- In-app notifications generated from activity events, with unread counts and mark-one/mark-all actions.
- Expense edit/reversal database workflows with revision snapshots and activity events.
- Environment template and security / setup documentation.

## Local setup
See docs/SETUP.md. Never commit real environment files or server secrets.

## Development status
This is the first implementation foundation, not a completed production release. Full end-to-end/security tests, production database verification, and deployment hardening remain to be implemented and verified against the PRD.
