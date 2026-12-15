# Security baseline

- Browser code may contain only the Supabase project URL and publishable key.
- Supabase service-role keys, database passwords, and Gemini API keys are server-only.
- Never commit local environment files. Keep the real .env outside version control.
- RLS is required on every user-owned table.
- Financial values are integer minor units; do not use floating-point amounts.
- AI and OCR output must remain untrusted draft data until a user reviews and confirms it.
- Do not log access tokens, passwords, receipt contents, or provider secrets.
- Before production, run authorization tests for every role and review all RLS policies.

- Receipt files are stored in a private Supabase Storage bucket; the UI opens them with short-lived signed URLs.
- Gemini extraction is rate-limited, requires an explicit cloud-processing consent flag, redacts common sensitive identifiers, and returns an editable draft only.
- Never treat OCR or AI output as trusted financial data. The server validates amounts, participants, and split reconciliation before writing the ledger.

- Trip-admin capabilities are stored per trip and assigned only by the trip creator. Security-definer database functions enforce each delegated permission; authenticated clients have no direct write access to the permission table.
- Notifications are generated from activity events, are readable only by their recipient, and can be marked read only through recipient-scoped database functions.
- Member removal preserves historical financial and activity records while active-membership checks deny further trip access.
