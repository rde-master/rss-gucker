import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { RouterProvider } from 'react-router';
import { ApiError } from './lib/api';
import { startAppUpdates } from './lib/appUpdate';
import { keys } from './lib/queries';
import { ThemeProvider } from './lib/theme';
import { router } from './router';
import './index.css';

/** Abgelaufene Sitzung: Nutzer zurücksetzen, die Zugangsprüfung leitet zur Anmeldung. */
function onError(error: unknown) {
  if (error instanceof ApiError && error.status === 401 && queryClient.getQueryData(keys.me)) {
    queryClient.setQueryData(keys.me, null);
  }
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Bei 4xx nicht wiederholen, bei Netzwerk-/Serverfehlern einmal.
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1,
    },
  },
});

// Neue Versionen ohne Schließen des Browsers einspielen.
let lastPath = router.state.location.pathname;
startAppUpdates((listener) =>
  router.subscribe((state) => {
    if (state.navigation.state !== 'idle' || state.location.pathname === lastPath) return;
    lastPath = state.location.pathname;
    listener();
  }),
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        {/* Animationen respektieren „Bewegung reduzieren“ des Systems. */}
        <MotionConfig reducedMotion="user">
          <RouterProvider router={router} />
        </MotionConfig>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
