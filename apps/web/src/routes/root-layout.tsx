import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet } from 'react-router';
import { signOut, useSession } from '../session/session';

export function RootLayout() {
  return (
    <div className="mx-auto min-h-screen max-w-5xl px-4 py-6">
      <header className="mb-8 flex items-center justify-between gap-4">
        <Link to="/" className="text-lg font-bold text-seat-available">
          SeatLock
        </Link>
        <AccountMenu />
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}

function AccountMenu() {
  const { status, user } = useSession();
  const queryClient = useQueryClient();

  if (status === 'loading') return null;
  if (!user) {
    return (
      <nav aria-label="Account" className="flex gap-4 text-sm">
        <Link to="/login">Log in</Link>
        <Link to="/register">Sign up</Link>
      </nav>
    );
  }
  const logOut = async () => {
    try {
      await signOut();
    } finally {
      queryClient.clear(); // the next person on this browser must not see cached data
    }
  };
  return (
    <div className="flex items-center gap-4 text-sm">
      <span>
        {user.name}
        {user.role !== 'customer' && <span className="text-ink-muted"> ({user.role})</span>}
      </span>
      <button type="button" className="underline" onClick={() => void logOut().catch(() => {})}>
        Log out
      </button>
    </div>
  );
}
