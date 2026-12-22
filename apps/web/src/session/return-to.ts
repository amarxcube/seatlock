/**
 * Where to go after signing in. Only paths on this site: anything else would let a crafted link
 * send people to another site right after they sign in.
 */
export function safeReturnTo(value: string | null): string {
  if (!value || !URL.canParse(value, window.location.origin)) return '/';
  const url = new URL(value, window.location.origin);
  const local = value.startsWith('/') && url.origin === window.location.origin;
  return local ? url.pathname + url.search + url.hash : '/';
}
