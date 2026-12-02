# WorkOS sign-in for the portals

Status: step 1 of 4, the backend, is built and switched off. Merging step 1 changes nothing for contributors or reviewers; step 2 changes one case only (below), and sign-in itself changes at step 3. This page is for maintainers: the plan, what the backend does, the one-time setup and the switch.

## Why

The contributor portal (`apps/regions/nz/verification.html`) and the review portal (`apps/regions/nz/review.html`) sign in with a Google ID token. The token lasts one hour, and only Google One Tap can renew it, which iOS Safari declines, so contributors in the field are signed out mid-entry. WorkOS AuthKit issues a short access token together with a refresh token, and renews the access token silently.

## Design

1. WorkOS AuthKit becomes the project's sole sign-in, with Google as a WorkOS connection and a one-time email code as the other method. The project's `users` table stays the authority for roles and access.
2. The backend, not the page, decides which sign-in is live. The deployment setting `POW_AUTH_WORKOS` is off unless set to `1`, and while it is off the backend refuses every WorkOS identity, whatever a page sends.
3. A WorkOS identity is matched to a `users` row by its WorkOS user ID only. No email address is read or bound at sign-in. Existing people are linked ahead of time by an admin-run script; new people join through WorkOS invitations and are then linked. Rows with the admin, reviewer, curator or PI role are linked by hand only.
4. WorkOS requires two-factor sign-in for reviewers and admins.
5. A custom authentication domain is set up at the switchover, and the portals' WorkOS client is built then, for AuthKit's production mode on that domain.

## The four steps

1. **Backend, switched off.** The `workos_subject` field, the linking mutations, the audit table and the backend switch are deployed with `POW_AUTH_WORKOS` unset. The portals are unchanged and sign in with Google exactly as before.
2. **Link existing people.** An admin-run script, written at this step, calls `users:adminLinkWorkosSubject` for each contributor row with that person's WorkOS user ID from the production WorkOS environment. It never passes `handLinked`, so it cannot link a row with the admin, reviewer, curator or PI role; the project lead links those by hand. Nothing is switched on. A linked row is closed to Google's claim by email outside the rollback window, so the script links only rows already claimed through Google (with an `auth_subject`), whose people keep signing in with Google until step 3; a pending invitation is linked once its person is to sign in through WorkOS.
3. **Client and switch.** The portals' WorkOS client is designed and built at this step, for AuthKit's production mode on the custom authentication domain, where the session cookie is first-party: the sign-in card, the callback page, renewal before each request, sign-out, and how one device's tabs share a session. Then set up the custom domain, require two-factor sign-in for reviewers and admins in WorkOS, set `POW_AUTH_WORKOS=1` on the deployment, and publish the client (see "Order of the switch"). Google is kept for about two weeks behind the rollback flag, `POW_AUTH_GOOGLE_ROLLBACK=1`; removing the flag closes Google sign-in.
4. **Remove Google.** Remove the Google provider from `convex/auth.config.ts`, the Google path in `convex/lib/auth.ts` and `users:claimInvite`, and the rollback flag.

## Backend

`convex/auth.config.ts` accepts three providers: Google, as before, and the two WorkOS issuers that Convex's AuthKit guide lists (`https://api.workos.com/` with the client ID as audience, and `https://api.workos.com/user_management/<client ID>`), both checked against the WorkOS keys for the client ID. `convex/lib/auth.ts` then applies the project's rules:

- **The switch.** While `POW_AUTH_WORKOS` is not `1`, any identity whose issuer is on WorkOS's host is refused in `requireUser`, `users:me`, `users:claimInvite` and `users:bootstrapFirstAdmin`, with "WorkOS sign-in is not switched on for this project yet". Every other function reaches the user through `requireUser`. With the switch on, a WorkOS token is accepted only if its issuer is exactly one of the two forms for the deployment's `WORKOS_CLIENT_ID`, and a Google identity is accepted only while `POW_AUTH_GOOGLE_ROLLBACK=1` is also set, so outside that window a Google session cannot step round the two-factor sign-in WorkOS requires. The one exception is `users:bootstrapFirstAdmin`, which accepts Google with the setup token on a deployment with no users at all.
- **Matching.** A WorkOS identity reaches only the row whose `workos_subject` equals its WorkOS user ID (the token's `sub`). The key leaves out the issuer, because both accepted issuer forms name the same user. No email or other claim decides the row, so no JWT template is needed; the name claim, when present, only fills an empty display name when a pending row is activated. An identity no row is linked to reaches nothing: `users:me` returns `null`, `requireUser` refuses it, and `users:claimInvite` says the account is not linked yet. A different WorkOS account holding a recycled or reassigned mailbox therefore reaches nothing, because the email address plays no part. Convex cannot tell who is behind the linked WorkOS account itself: if WorkOS lets a mailbox holder into that account (by an email code, say), Convex sees the linked ID. WorkOS's own account controls, and two-factor sign-in for reviewers and admins, are the protection there.
- **Claiming.** `users:claimInvite` through WorkOS writes no link. On a linked pending row it activates the row and records the contributor's initials; on a linked active row it changes nothing; a disabled row is refused.
- **Disabled rows.** A WorkOS session's `users:me` never returns a disabled row's record: it returns `null`, or refuses first when the row is a service row or holds a role whose link is not confirmed by hand.
- **Privileged roles.** A row holding the admin, reviewer, curator or PI role is reached through WorkOS only if its current link was confirmed by hand: the row's latest event in `user_auth_events` is a link of that WorkOS user ID with `hand_linked`. An unlink retires earlier confirmations, so a relink starts unconfirmed. A contributor's link does not carry such a role granted later through `users:inviteUser` or `users:adminUpsertUser`: the person is refused until the project lead confirms the same link by hand.
- **Service rows.** No row carrying the `service` role, mixed roles included, opens to a WorkOS session, and the linking mutation refuses one.
- **The first admin.** `users:bootstrapFirstAdmin` is made through Google; a WorkOS account is linked to it afterwards.

While WorkOS is switched off, a Google identity is matched by `auth_subject`, and Google's `claimInvite` binds `auth_subject` on a pending invitation by email, as before, for every row that has never been linked to a WorkOS account. A row that is or has been linked (it has a `workos_subject`, or `user_auth_events` records a link for it) is WorkOS-managed: Google's `claimInvite` refuses to bind it to a Google account by email unless the rollback flag below is set (a Google identity already bound to the row still matches it directly), and even then takes it only with an email Google reports as verified, and never a row bound to another Google account, a service row or a disabled row. The command-line tool's service identity is unchanged.

`convex/workos-identity.node-test.mjs` covers the switch, the issuers, the absence of email binding, linking and its refusals, unlinking, disabled and service rows, re-invited rows, the rollback flag and the Google path.

### Linking and unlinking a WorkOS account

Both mutations are internal: they run only with the deployment's admin key, for example `npx convex run users:adminLinkWorkosSubject '{"email":"ra@example.org","workosSubject":"user_01…","note":"step 2 linking"}'`. Each change writes a row to `user_auth_events` with the user, the action, the WorkOS user ID and the note. Both are deployment data changes and need the project lead's instruction.

- `users:adminLinkWorkosSubject` takes the row's email, the WorkOS user ID (`user_` followed by letters and digits) and a note saying why. It refuses an unknown email, a service row, a disabled row, a row already linked to another WorkOS account, and a WorkOS account already linked to another row. A row with the admin, reviewer, curator or PI role needs `handLinked: true`. Linking the same account again changes nothing, except that `handLinked: true` records the hand confirmation a contributor's link needs once the row gains such a role.
- `users:adminUnlinkWorkosSubject` takes the row's email and a note, and removes the link, for a person who replaced their WorkOS account. The row keeps its status and roles. The old account then reaches nothing, and the replacement is linked with `adminLinkWorkosSubject`. The row stays WorkOS-managed, so nothing can reclaim it by email outside the rollback window.

A new person joins through a WorkOS invitation: an admin invites the person in the project (`users:inviteUser`, a pending row) and in WorkOS, and links the WorkOS user ID to the pending row. The person's first sign-in activates it. Until the link exists, `users:claimInvite` says the account is not linked yet.

### Rolling back to Google

`POW_AUTH_GOOGLE_ROLLBACK=1` opens the Google window. While WorkOS is on, it lets Google sessions in beside WorkOS ones; in any state, it lets Google's `claimInvite` bind a WorkOS-managed row with no Google identity, pending or active, to the Google account with its verified email. Both are exposures: a Google session skips WorkOS's two-factor sign-in, and a verified email can claim a WorkOS-only row. Keep the window short, and remove the flag once the people who need it have signed in.

To roll back after step 3, return the portals to Google sign-in and remove `POW_AUTH_WORKOS` from the deployment, which refuses WorkOS identities at once and accepts Google ones again. A person linked at step 2 keeps their Google identity (`auth_subject`) and signs in with Google as before. A person who joined through WorkOS only has no Google identity on their row; for them, set `POW_AUTH_GOOGLE_ROLLBACK=1` until they have signed in with Google. The code only reads these variables, and nothing in the repository sets them.

## One-time setup

### WorkOS dashboard

WorkOS keeps a staging and a production environment, each with its own client ID. `WORKOS_CLIENT_ID` on the Convex deployment, and later the portals' client, must name the same environment, and the WorkOS user IDs linked at step 2 must come from it.

1. **Methods.** Enable Google (Authentication, OAuth providers, Google) and the email code. Production needs the project's own Google OAuth client ID and secret, with WorkOS's callback address added to that Google client. If the environment offers it, turn off open sign-up, so that only invited people create WorkOS accounts; an account no row is linked to reaches nothing either way.
2. **Two-factor sign-in.** Require it for reviewers and admins (step 3).
3. **Redirects, sign-out redirects and allowed origins.** Set at step 3, for the client built then.

### Convex

Set `WORKOS_CLIENT_ID` on the deployment before deploying this backend: Convex refuses an auth configuration that reads an unset variable. Leave `POW_AUTH_WORKOS` unset until step 3.

## Order of the switch (step 3)

1. Check real sign-ins with the new client against a separate development deployment, never the live one, with `POW_AUTH_WORKOS=1` set there and the staging client:
   - a linked account signs in, and a pending linked row becomes active;
   - a reload keeps the session, and sign-out ends it;
   - **the negative check:** an account no row is linked to signs in at WorkOS and is refused with "This WorkOS account is not linked to a project account yet", and no `users` row changes.
2. On the live deployment, confirm that `WORKOS_CLIENT_ID` names the production client and that every linked `workos_subject` is a production WorkOS user ID. Unlink any row linked to a staging user.
3. Set `POW_AUTH_GOOGLE_ROLLBACK=1`, then `POW_AUTH_WORKOS=1`, on the live deployment. Google sign-in keeps working, behind the flag.
4. Publish the portals' WorkOS client, naming the same WorkOS environment as `WORKOS_CLIENT_ID`. Every contributor then signs in again, through WorkOS.
5. After about two weeks, remove `POW_AUTH_GOOGLE_ROLLBACK`. Google sign-in then ends; step 4 removes its code.

Rolling back is described under "Rolling back to Google".
