# ADR-0018: Accept a just-replaced refresh token for 10 seconds

- **Status:** Accepted
- **Date:** 2026-12-22
- **Amends:** reuse detection in [ADR-0008](0008-auth-jwt-rotating-refresh-tokens.md)

## Context

Every page load swaps the refresh token for a new one. Under ADR-0008, any use of an old token counts as theft and ends the session.

If the page is reloaded while the swap is in progress, the browser drops the response and never stores the new token. The next page load sends the old one, and the user is logged out. In Chrome, two reloads 100 ms apart caused this in 6 of 6 tries when the response took 200 ms or longer. The browser can't prevent it: page scripts can't read the cookie or tell whether the swap finished.

## Decision

A refresh token that was replaced less than 10 seconds ago is accepted again:

- It gets a new token in the same family, and **whatever replaced it is replaced in turn**. A family never has more than one active token. The displaced one gets the same 10 seconds.
- It is accepted only while the family still has a working token. After a logout, a password reset or detected reuse, old tokens are refused immediately.
- The 10 seconds count from the first replacement; using the token again doesn't extend them.
- Refresh, login, logout, password reset and seeding all lock the user's row before they read or change tokens. Without that, several refreshes sent at once could outrun a logout or reset and leave a working token behind.

After 10 seconds, ADR-0008 applies unchanged: the family is revoked.

## Alternatives considered

- **Keep ADR-0008 as it is:** the strictest, but ordinary reloads log people out.
- **Leave the first replacement working too:** simpler, but a thief and the real user could then each hold a working session, and the theft would never be noticed.
- **Send the same replacement again:** we'd have to store it readable or encrypted, and we store only hashes.

## Consequences

- **Positive:** reloading or losing a response no longer logs people out.
- **Negative:**
  - A stolen token used within the 10 seconds isn't noticed at that moment. It is noticed when the real user next refreshes, normally within 15 minutes of use. If they never come back, the thief can keep the session going until it is revoked, for example by a password reset.
  - Simultaneous requests with one token now all succeed, although only the last of the new tokens stays active. The web app still sends one refresh at a time.
