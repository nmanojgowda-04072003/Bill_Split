# TripSplit

AI-assisted collaborative group travel expense management.

## Stack
- React + TypeScript + Vite
- Node.js + Express (Vercel serverless API)
- Supabase PostgreSQL and Auth
- Google Gemini API (server-side only)
- Tesseract.js local OCR

## Status
Initial repository bootstrap. Implementation will follow the approved TripSplit PRD v2.0.

## Security
Never commit `.env` files or server secrets. Copy `.env.example` to `.env` for local development. Keep Supabase service-role, database password, and Gemini API key server-side only.

## Local setup
1. Install Node.js LTS.
2. Copy `.env.example` to `.env` and fill in credentials locally.
3. Run `npm install`.
4. Run `npm run dev`.

See `docs/SETUP.md` for detailed setup and deployment guidance.
