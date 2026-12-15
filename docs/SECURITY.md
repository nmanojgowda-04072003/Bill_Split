# Security baseline

- Browser code may contain only the Supabase project URL and publishable key.
- Supabase service-role keys, database passwords, and Gemini API keys are server-only.
- Never commit local environment files. Keep the real .env outside version control.
- RLS is required on every user-owned table.
- Financial values are integer minor units; do not use floating-point amounts.
- AI and OCR output must remain untrusted draft data until a user reviews and confirms it.
- Do not log access tokens, passwords, receipt contents, or provider secrets.
- Before production, run authorization tests for every role and review all RLS policies.
