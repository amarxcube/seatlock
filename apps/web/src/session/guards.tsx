import type { UserRole } from '@seatlock/shared';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { safeReturnTo } from './return-to';
import { useSession } from './session';

function Checking() {
  return <p className="text-ink-muted">Checking your session…</p>;
}

/**
 * Layout route for pages that need a sign-in and, optionally, a role. This is only for a sensible
 * UI: the API enforces access.
 */
export function RequireUser({ roles }: { roles?: UserRole[] }) {
  const { status, user } = useSession();
  const { pathname, search } = useLocation();
  if (status === 'loading') return <Checking />;
  if (!user) {
    return <Navigate to={`/login?returnTo=${encodeURIComponent(pathname + search)}`} replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return (
      <div role="alert">
        <h1 className="text-2xl font-semibold">You don't have access to this page</h1>
        <p className="mt-2 text-ink-muted">You're signed in as {user.email}.</p>
      </div>
    );
  }
  return <Outlet />;
}

/** Layout route for the login and register pages: sends people on once they are signed in. */
export function GuestOnly() {
  const status = useSession((session) => session.status);
  const [params] = useSearchParams();
  if (status === 'loading') return <Checking />;
  if (status === 'signed-in') return <Navigate to={safeReturnTo(params.get('returnTo'))} replace />;
  return <Outlet />;
}
