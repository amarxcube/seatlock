/** Base URL of the API, set at build time. On staging it is a path on this site (ADR-0016). */
export const API_URL = new URL(
  import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1',
  window.location.origin,
).href;
