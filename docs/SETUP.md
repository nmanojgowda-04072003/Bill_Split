# TripSplit setup

## Requirements
Node.js 20.19+ or 22.12+, npm, and a Supabase project.

## Local environment
1. Copy .env.example to .env.
2. Set VITE_SUPABASE_URL to the Supabase project URL.
3. Set VITE_SUPABASE_ANON_KEY to the Supabase publishable key.
4. Set SUPABASE_URL and SUPABASE_ANON_KEY for the server-side user-scoped Supabase client.
5. Keep SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, and GEMINI_API_KEY server-side only.
6. Set APP_BASE_URL to the deployed application URL and GEMINI_MODEL to the PRD-selected model.
7. Never commit .env.

## Database
Install the Supabase CLI, authenticate, link your project, then apply migrations:

    npm install -g supabase
    supabase login
    supabase link --project-ref YOUR_PROJECT_REF
    supabase db push

Review migrations before applying them to a production database.

## Run locally
    npm install
    npm run dev

Vite runs on port 5173 and proxies /api to the local API on port 3001.

## Vercel
Import this GitHub repository into Vercel. Configure environment variables in Project Settings > Environment Variables. Never add server secrets to variables prefixed with VITE_.

## Security
The Supabase publishable key is intentionally browser-visible; RLS is mandatory. The service-role key bypasses RLS and must only be used by trusted server code. Never put database passwords or Gemini keys in client bundles, source files, screenshots, or logs.
