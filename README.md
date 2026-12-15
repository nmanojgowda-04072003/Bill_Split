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
- Integer-minor-unit expense split and zero-sum balance primitives with tests.
- Environment template and security / setup documentation.

## Local setup
See docs/SETUP.md. Never commit real environment files or server secrets.

## Development status
This is the first implementation foundation, not a completed production release. Expense lifecycle, invitation workflows, role administration, settlement confirmation, receipt storage, OCR, Gemini Smart Add, exports, end-to-end tests, and production hardening remain to be implemented and verified against the PRD.
