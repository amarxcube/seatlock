import { createBrowserRouter } from 'react-router';
import { ErrorPage } from './routes/error-page';
import { RootLayout } from './routes/root-layout';
import { GuestOnly } from './session/guards';

// Route bundles are lazy-loaded (architecture §6); the full route map arrives phase by phase.
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, lazy: () => import('./routes/home') },
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', lazy: () => import('./routes/login') },
          { path: 'register', lazy: () => import('./routes/register') },
        ],
      },
      { path: 'forgot-password', lazy: () => import('./routes/forgot-password') },
      { path: 'reset-password', lazy: () => import('./routes/reset-password') },
    ],
  },
]);
