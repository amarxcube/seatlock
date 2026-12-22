import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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
  const [failed, setFailed] = useState(false);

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
    setFailed(false);
    try {
      await signOut();
      queryClient.clear(); // the next person on this browser must not see cached data
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="flex items-center gap-4 text-sm">
      {failed && (
        <span role="alert" className="text-timer-danger">
          You're still logged in. Please try again.
        </span>
      )}
      <span>
        {user.name}
        {user.role !== 'customer' && <span className="text-ink-muted"> ({user.role})</span>}
      </span>
      <button type="button" className="underline" onClick={() => void logOut()}>
        Log out
      </button>
    </div>
  );
}
