# TripSplit in-app notification verification

Run these checks after applying all Supabase migrations, including 202612160011.

## Event fan-out

1. Create a trip with three active members.
2. Add an expense as member A. Members B and C receive one unread notification; A does not receive their own event notification.
3. Edit and reverse an expense. Other active members receive the corresponding notification.
4. Record a repayment. The other active members receive a pending repayment notification.
5. Confirm or reject the repayment as its recipient. Other active members receive the result notification.
6. Approve a pending join request. The newly active member and existing active members receive the approval event, excluding the actor.
7. Reject a pending join request. The requester receives the rejection notification even though their membership remains inactive.
8. Remove a member. The removed member receives a removal notification; remaining active members receive the event.

## Read state and authorization

- A user can list only notifications addressed to their own user ID.
- Unread count equals the number of unread rows for that user.
- Mark-one-read changes only the selected user's notification.
- Mark-all-read changes only the current user's notifications.
- A user cannot mark another user's notification as read by changing the ID in the request.
- Duplicate trigger execution cannot create duplicate notifications for the same activity event and recipient.
- Notifications remain available to their owner even if they are removed from the trip, but trip access remains denied.

## Client behaviour

- Bell badge reflects unread count.
- Opening the panel reloads recent notifications.
- Mark all read clears the badge.
- Selecting a notification marks it read and opens its trip if the user still has access.
- Network errors show a recoverable message and do not crash the workspace.
