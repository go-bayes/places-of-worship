# WorkOS sign-in for the portals

Status: step 1 of 4 is built and switched off. Merging step 1 changes nothing for contributors or reviewers; step 2 changes one case only (below), and sign-in itself changes at step 3. This page is for maintainers: the plan, what the code does, the one-time setup and the switch.

## Why

The contributor portal (`apps/regions/nz/verification.html`) and the review portal (`apps/regions/nz/review.html`) sign in with a Google ID token. The token lasts one hour, and only Google One Tap can renew it, which iOS Safari declines, so contributors in the field are signed out mid-entry. WorkOS AuthKit issues a short access token together with a refresh token, and renews the access token silently.

## Decisions (2 December 2026)

1. WorkOS AuthKit becomes the project's sole sign-in, with Google as a WorkOS connection and a one-time email code as the other method. The project's `users` table stays the authority for roles and access.
2. The backend, not the page, decides which sign-in is live. The deployment setting `POW_AUTH_WORKOS` is off unless set to `1`, and while it is off the backend refuses every WorkOS identity, whatever the page's `workosClientId` says.
3. A WorkOS identity is matched to a `users` row by its WorkOS user ID only. No email address is read or bound at sign-in. Existing people are linked ahead of time by an admin-run script; new people join through WorkOS invitations and are then linked. Rows with the admin, reviewer, curator or PI role are linked by hand only.
4. WorkOS requires two-factor sign-in for reviewers and admins.
5. A custom authentication domain is set up at the switchover.

## The four steps

1. **Build, switched off.** The code, the `workos_subject` field, the linking mutations and the backend switch are deployed with `POW_AUTH_WORKOS` unset and `workosClientId` empty. Google sign-in works exactly as before.
2. **Link existing people.** An admin-run script, written at this step, calls `users:adminLinkWorkosSubject` for each contributor row with that person's WorkOS user ID from the production WorkOS environment. It never passes `handLinked`, so it cannot link a row with the admin, reviewer, curator or PI role; the project lead links those by hand. Nothing is switched on. A linked row is closed to Google's claim by email outside the rollback window, so the script links only rows already claimed through Google (with an `auth_subject`), whose people keep signing in with Google until step 3; a pending invitation is linked once its person is to sign in through WorkOS.
3. **Switch on.** Set up the custom authentication domain and move the client to AuthKit's production mode on it (a code change at this step), require two-factor sign-in for reviewers and admins in WorkOS, set `POW_AUTH_WORKOS=1` on the deployment, then commit the client ID in `workosClientId` (see "Order of the switch"). Google is kept for about two weeks behind the rollback flag, `POW_AUTH_GOOGLE_ROLLBACK=1`; removing the flag closes Google sign-in.
4. **Remove Google.** Remove the Google provider from `convex/auth.config.ts`, the Google path in `convex/lib/auth.ts` and `users:claimInvite`, and the rollback flag.

## How it works

- **Two switches.** The backend switch, `POW_AUTH_WORKOS=1` on the Convex deployment, decides whether WorkOS identities are accepted at all. The page switch, `workosClientId` in `apps/regions/nz/js/convex-config.js`, decides which sign-in the portals offer. It is read by both portals and by the callback page. Empty, the portals keep the Google ID token exactly as before. Set to the WorkOS client ID (`client_01…`, not a secret), both portals sign in through WorkOS. The backend switch goes on first.
- **The library.** `apps/vendor/authkit-js@0.20.5/dist/authkit.iife.min.js`, a browser build of `@workos-inc/authkit-js` 0.20.5; its README records the provenance and build. The portals load it on first use in WorkOS mode only (`WORKOS_LIBRARY_SRC` in `convex-task-client.js`), so Google mode loads nothing new; the callback page loads it with a script tag. `apps/regions/nz/js/convex-task-client.js` creates the AuthKit client with `devMode: true`, so the refresh token is kept in the page's local storage. The library's production mode renews through a cookie on `api.workos.com`, which iOS Safari blocks as a third-party cookie. The strict content security policy on every page is the mitigation for keeping a refresh token in local storage. Setting up the custom authentication domain does not by itself change this: at step 3 the client also moves to production mode on that domain, where the cookie is first-party, the check that decides whether a reload can restore a session (`canRestoreSession`, which now looks for the refresh token in local storage) changes with it, and the custom domain joins `connect-src` in `scripts/stamp_csp.mjs`.
- **Sign-in.** The sign-in card shows a **Sign in with Google** button. It records the page and the contributor's initials in the tab's session storage and calls `authkit.signIn()`, which goes to the WorkOS hosted page. WorkOS returns to `apps/regions/nz/auth-callback.html`, one page for both portals, which exchanges the code and goes back to the page that started the sign-in, query string included. The return address is checked to be on the same site.
- **Each request.** Before each Convex request the client asks `authkit.getAccessToken()`, which renews the access token when it is close to expiry. A session AuthKit cannot renew signs the client out, and the request reports "Your sign-in expired. Sign in again, then retry.", the message the portals already handle. A successful answer is returned before anything else is read, so a result whose text happens to say "token" never ends the session; only a 401, or an error that opens with "Authentication required" or "Unauthenticated", does. A tab keeps the WorkOS account it was established for: AuthKit's refresh credential is shared by every tab on the site, so if another tab signs in to a different account, this tab never sends that account's token, leaves that account's session alone (also at sign-out, through a record of which account the shared session belongs to, `powWorkosSessionOwner:v1`), and asks for a reload. The callback page records which account its exchange signed in; if the portal then finds the device holding another account, it opens as nobody, sends nothing, and asks for the sign-in again. A lost connection (to WorkOS during renewal, or to the backend during the request or while its answer is read), a rate limit, a 5xx answer other than Convex's 560 function error, or an answer that is empty or not JSON, unless its status is 401 or 403, keeps the session for a retry. A first claim that fails in transit keeps the sign-in hand-off, so the retry still carries the contributor's initials. These rules apply in WorkOS mode only; in Google mode the client reads every answer exactly as it did before.
- **Reloads.** A kept refresh token restores the session on the next page load, as a kept Google token did, so saved drafts and pin resume are unchanged. The first load after a sign-in calls `users:claimInvite` before any other request.
- **Sign-out.** The sign-out button calls `authkit.signOut({ navigate: false, returnTo })`, with `returnTo` the contributor portal on the page's own origin: the refresh token leaves the device and the portal clears its own state as before, and the client asks WorkOS to end the session; that request is best effort, and the device is signed out whether or not it reaches WorkOS. The device's other tabs of that account send nothing more: before each request a tab checks the device's record of whose session it holds (`powWorkosSessionOwner:v1`), which sign-out clears and a new sign-in rewrites at the code exchange. A tab already showing protected data keeps showing it until its next request or reload.

## Backend

`convex/auth.config.ts` accepts three providers: Google, as before, and the two WorkOS issuers that Convex's AuthKit guide lists (`https://api.workos.com/` with the client ID as audience, and `https://api.workos.com/user_management/<client ID>`), both checked against the WorkOS keys for the client ID. `convex/lib/auth.ts` then applies the project's rules:

- **The switch.** While `POW_AUTH_WORKOS` is not `1`, any identity whose issuer is on WorkOS's host is refused in `requireUser`, `users:me`, `users:claimInvite` and `users:bootstrapFirstAdmin`, with "WorkOS sign-in is not switched on for this project yet". Every other function reaches the user through `requireUser`. With the switch on, a WorkOS token is accepted only if its issuer is exactly one of the two forms for the deployment's `WORKOS_CLIENT_ID`, and a Google identity is accepted only while `POW_AUTH_GOOGLE_ROLLBACK=1` is also set, so outside that window a Google session cannot step round the two-factor sign-in WorkOS requires. The one exception is `users:bootstrapFirstAdmin`, which accepts Google with the setup token on a deployment with no users at all.
- **Matching.** A WorkOS identity reaches only the row whose `workos_subject` equals its WorkOS user ID (the token's `sub`). The key leaves out the issuer, because both accepted issuer forms name the same user. No email or other claim decides the row, so no JWT template is needed; the name claim, when present, only fills an empty display name when a pending row is activated. An identity no row is linked to reaches nothing: `users:me` returns `null`, `requireUser` refuses it, and `users:claimInvite` says the account is not linked yet. A different WorkOS account holding a recycled or reassigned mailbox therefore reaches nothing, because the email address plays no part. Convex cannot tell who is behind the linked WorkOS account itself: if WorkOS lets a mailbox holder into that account (by an email code, say), Convex sees the linked ID. WorkOS's own account controls, and two-factor sign-in for reviewers and admins, are the protection there.
- **Claiming.** `users:claimInvite` through WorkOS writes no link. On a linked pending row it activates the row and records the contributor's initials; on a linked active row it changes nothing; a disabled row is refused.
- **Disabled rows.** A WorkOS session's `users:me` never returns a disabled row's record: it returns `null`, or refuses first when the row is a service row or holds a role whose link is not confirmed by hand.
- **Privileged roles.** A row holding the admin, reviewer, curator or PI role is reached through WorkOS only if its current link was confirmed by hand: the row's latest event in `user_auth_events` is a link of that WorkOS user ID with `hand_linked`. An unlink retires earlier confirmations, so a relink starts unconfirmed. A contributor's link does not carry such a role granted later through `users:inviteUser` or `users:adminUpsertUser`: the person is refused until the project lead confirms the same link by hand.
- **Service rows.** No row carrying the `service` role, mixed roles included, opens to a WorkOS session, and the linking mutation refuses one.
- **The first admin.** `users:bootstrapFirstAdmin` is made through Google; a WorkOS account is linked to it afterwards.

While WorkOS is switched off, a Google identity is matched by `auth_subject`, and Google's `claimInvite` binds `auth_subject` on a pending invitation by email, as before, for every row that has never been linked to a WorkOS account. A row that is or has been linked (it has a `workos_subject`, or `user_auth_events` records a link for it) is WorkOS-managed: Google's `claimInvite` refuses it unless the rollback flag below is set, and even then takes it only with an email Google reports as verified, and never a row bound to another Google account, a service row or a disabled row. The command-line tool's service identity is unchanged.

`convex/workos-identity.node-test.mjs` covers the switch, the issuers, the absence of email binding, linking and its refusals, unlinking, disabled and service rows, re-invited rows, the rollback flag and the Google path.

### Linking and unlinking a WorkOS account

Both mutations are internal: they run only with the deployment's admin key, for example `npx convex run users:adminLinkWorkosSubject '{"email":"ra@example.org","workosSubject":"user_01…","note":"step 2 linking"}'`. Each change writes a row to `user_auth_events` with the user, the action, the WorkOS user ID and the note. Both are deployment data changes and need the project lead's instruction.

- `users:adminLinkWorkosSubject` takes the row's email, the WorkOS user ID (`user_` followed by letters and digits) and a note saying why. It refuses an unknown email, a service row, a disabled row, a row already linked to another WorkOS account, and a WorkOS account already linked to another row. A row with the admin, reviewer, curator or PI role needs `handLinked: true`. Linking the same account again changes nothing, except that `handLinked: true` records the hand confirmation a contributor's link needs once the row gains such a role.
- `users:adminUnlinkWorkosSubject` takes the row's email and a note, and removes the link, for a person who replaced their WorkOS account. The row keeps its status and roles. The old account then reaches nothing, and the replacement is linked with `adminLinkWorkosSubject`. The row stays WorkOS-managed, so nothing can reclaim it by email outside the rollback window.

A new person joins through a WorkOS invitation: an admin invites the person in the project (`users:inviteUser`, a pending row) and in WorkOS, and links the WorkOS user ID to the pending row. The person's first sign-in activates it. Until the link exists, the sign-in card says the account is not linked yet.

### Rolling back to Google

`POW_AUTH_GOOGLE_ROLLBACK=1` opens the Google window. While WorkOS is on, it lets Google sessions in beside WorkOS ones; in any state, it lets Google's `claimInvite` bind a WorkOS-managed row with no Google identity, pending or active, to the Google account with its verified email. Both are exposures: a Google session skips WorkOS's two-factor sign-in, and a verified email can claim a WorkOS-only row. Keep the window short, and remove the flag once the people who need it have signed in.

To roll back, set `workosClientId` back to empty, which returns the portals to Google sign-in, and remove `POW_AUTH_WORKOS` from the deployment, which refuses WorkOS identities at once and accepts Google ones again. A person linked at step 2 keeps their Google identity (`auth_subject`) and signs in with Google as before. A person who joined through WorkOS only has no Google identity on their row; for them, set `POW_AUTH_GOOGLE_ROLLBACK=1` until they have signed in with Google. The code only reads these variables, and nothing in the repository sets them.

## One-time setup

### WorkOS dashboard

WorkOS keeps a staging and a production environment, each with its own client ID. The client ID in `convex-config.js` and `WORKOS_CLIENT_ID` on the Convex deployment must name the same environment, and the WorkOS user IDs linked at step 2 must come from it. Staging accepts `http` addresses on the local machine; production expects `https`.

1. **Redirects.** Add the callback addresses as redirect URIs, and make the live one the default:
   - `https://religionmap.org/apps/regions/nz/auth-callback.html` (live)
   - `http://localhost:8765/apps/regions/nz/auth-callback.html` and `http://127.0.0.1:8765/apps/regions/nz/auth-callback.html` (local checks, in the environment that allows them)
2. **Sign-out redirects.** Add `https://religionmap.org/apps/regions/nz/verification.html` and `http://localhost:8765/apps/regions/nz/verification.html`. The client asks WorkOS to return to `verification.html` on the page's own origin (`workosSignOutUri` in `convex-task-client.js`).
3. **CORS.** Add the allowed web origins `https://religionmap.org`, `http://localhost:8765` and `http://127.0.0.1:8765`. AuthKit's code exchange and renewal are browser fetches to `api.workos.com`, which answers only listed origins.
4. **Methods.** Enable Google (Authentication, OAuth providers, Google) and the email code. Production needs the project's own Google OAuth client ID and secret, with WorkOS's callback address added to that Google client. If the environment offers it, turn off open sign-up, so that only invited people create WorkOS accounts; an account no row is linked to reaches nothing either way.
5. **Two-factor sign-in.** Require it for reviewers and admins (step 3).

### Convex

Set `WORKOS_CLIENT_ID` on the deployment before deploying this backend: Convex refuses an auth configuration that reads an unset variable. Leave `POW_AUTH_WORKOS` unset until step 3.

## Order of the switch (step 3)

1. Check a real sign-in against a separate development deployment, never the live one, with `POW_AUTH_WORKOS=1` set there and the staging client ID as `workosClientId` in a local, uncommitted copy of `convex-config.js` on `http://localhost:8765`:
   - a linked account signs in, lands signed in, and a pending linked row becomes active;
   - a reload keeps the session, and sign-out returns the card;
   - **the negative check:** an account no row is linked to signs in at WorkOS and is refused on the sign-in card with "This WorkOS account is not linked to a project account yet", and no `users` row changes.
2. On the live deployment, confirm that `WORKOS_CLIENT_ID` names the production client and that every linked `workos_subject` is a production WorkOS user ID. Unlink any row linked to a staging user.
3. Set `POW_AUTH_GOOGLE_ROLLBACK=1`, then `POW_AUTH_WORKOS=1`, on the live deployment. Google sign-in keeps working, behind the flag.
4. Commit the client ID in `convex-config.js` and the production-mode client: one line for the ID, naming the same environment as `WORKOS_CLIENT_ID`, with stamp bumps on the pages that load the changed scripts and in `tiles-v2-client.test.cjs`. Pages publishes it. In WorkOS mode the client discards a kept Google token, so every contributor signs in again, through WorkOS, on their first load of the new page.
5. After about two weeks, remove `POW_AUTH_GOOGLE_ROLLBACK`. Google sign-in then ends; step 4 removes its code.

Rolling back is described under "Rolling back to Google".
