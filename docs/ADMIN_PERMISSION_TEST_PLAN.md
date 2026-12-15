# TripSplit delegated admin permission verification

Apply all Supabase migrations to a disposable project before running these checks. Use three separate authenticated accounts: trip creator, delegated admin, and ordinary member.

## Permission assignment

1. Redeeming a valid invitation creates a pending membership request; the requester cannot read trip details, expenses, balances, or members before approval.
2. Only the creator and admins with approval permission are notified of the pending request.
3. Creator assigns an active member as an admin with no permissions. The member role becomes admin; every capability remains false.
4. Creator grants only invitation management. Admin can create an invitation but cannot approve a pending join request, remove members, or edit another member's expense.
5. Creator updates the same admin's permissions. Previously granted values must be loaded and preserved unless explicitly changed.
6. Creator revokes admin status. The member returns to member, and the permission row is deleted.
7. Non-creators attempting to assign, update, or revoke admin permissions receive a permission-denied response.
8. Attempts to grant permissions to the creator, a removed user, or a user outside the trip are rejected.

## Delegated actions

| Actor | Action | Expected |
|---|---|---|
| Creator | All supported administrative actions | Allowed |
| Admin with invitation permission | Create invitation | Allowed |
| Admin without invitation permission | Create invitation | Denied |
| Admin with approval permission | Approve/reject pending request | Allowed |
| Admin without approval permission | Approve/reject pending request | Denied |
| Admin with member-management permission | Remove ordinary member | Allowed |
| Admin with member-management permission | Remove creator or another admin | Denied |
| Admin with expense-review permission | Edit another member's expense | Allowed |
| Admin without expense-review permission | Edit another member's expense | Denied |
| Admin with expense-review permission | Reverse confirmed expense | Allowed |
| Ordinary member | Any delegated admin operation | Denied |

## Financial and membership invariants

- Every admin action is checked by a database function using the authenticated identity.
- Changing frontend state or calling the API directly cannot bypass the database permission check.
- Removing a member changes their membership status; it does not delete historical expenses, repayments, or audit events.
- A removed member cannot perform new trip operations.
- Ordinary active members cannot read pending join-request rows; only the creator or an admin with approval permission can read them.
- The expense ledger lock continues to block expense edits and reversals.
- Only the trip creator can assign/revoke admins and lock/unlock the ledger.
- Recipient-only repayment confirmation remains unchanged.
- Permission changes, member approvals/rejections, and removals create activity events.

## Deployment verification

1. Apply migration 202612160010 after existing migrations 0001 through 0009.
2. Confirm the trip_admin_permissions table has RLS enabled and no direct authenticated write grants.
3. Run the matrix above against the deployed API and Supabase database.
4. Inspect activity_events to verify each administrative operation is attributed to the authenticated actor.
5. Do not mark role administration production-ready until the three-account matrix passes.
