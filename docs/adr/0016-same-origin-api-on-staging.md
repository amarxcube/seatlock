# ADR-0016: Serve the staging API through the web app's own address

- **Status:** Accepted (`TRUST_PROXY_HOPS` became the list `TRUSTED_PROXIES`, because the two routes to the API pass different numbers of proxies)
- **Date:** 2026-12-22

## Context

The refresh token is a `SameSite=Strict` cookie ([ADR-0008](0008-auth-jwt-rotating-refresh-tokens.md)). Browsers only send such a cookie when the page and the API belong to the same *site*. On staging, the web app and the API have separate `onrender.com` addresses, and `onrender.com` is on the [public suffix list](https://publicsuffix.org/list/). Browsers therefore treat them as unrelated sites, the cookie is never sent, and users are logged out whenever the page reloads.

Local development isn't affected, because ports don't matter for this rule (`localhost:5173` and `localhost:3000` are the same site). Neither is a production setup with `app.` and `api.` under one domain of our own.

## Decision

On staging, the web app calls the API at `/api/v1` on its own address. A rewrite rule on the static site, in `render.yaml`, forwards `/api/*` to the API service. `VITE_API_URL` is `/api/v1`.

The cookie keeps its strict settings. The API stays reachable at its own address too, for the docs and health checks.

## Alternatives considered

- **`SameSite=None`:** the cookie would be sent from any site, so we'd need separate CSRF protection, and browsers that block third-party cookies would still drop it.
- **A custom domain with two subdomains:** the cleanest option and the likely one for production, but it needs a paid domain.
- **Refresh token in localStorage:** rejected in ADR-0008, because a script injection could steal it.

## Consequences

- **Positive:** login works the same everywhere, and staging needs no CORS for normal use.
- **Negative:**
  - API calls take one extra hop.
  - The API sees another proxy in front of it, so the number of proxies to trust for the client's IP address must match (`TRUST_PROXY_HOPS`).
  - The API's address is written into `render.yaml` and must be updated if the service is recreated.
  - Realtime (Phase 4) may have to connect to the API's own address. That works, because it uses the access token, not the cookie.
