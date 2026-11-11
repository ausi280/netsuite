import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MsalProvider } from '@azure/msal-react';

// Self-hosted brand font (Halyard Display, from public/fonts/ - no external font CDN at runtime).
import './styles/fonts.css';

import './styles/tokens.css';
import './styles/global.css';

import { createMsalInstance } from './auth/msalConfig';
import { App } from './App';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { clearReloadFlag, reloadOnceForNewDeploy } from './components/common/chunkReload';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const msalInstance = createMsalInstance();

function Root() {
  const tree = (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );

  // When the Entra ID App Registration isn't configured yet (blank client/tenant id), skip
  // MsalProvider entirely rather than constructing PublicClientApplication with an invalid
  // config. msal-react's hooks fall back to a safe stubbed context (unauthenticated) in this
  // case, so RequireAuth/LoginPage still render correctly instead of crashing.
  if (!msalInstance) {
    return tree;
  }

  return <MsalProvider instance={msalInstance}>{tree}</MsalProvider>;
}

// Vite fires this when a lazy page's bundle (or its CSS) can't be preloaded - after a deploy, an
// open tab still asks for the previous build's file names. Reload once to get the new build.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForNewDeploy()) event.preventDefault();
});

async function bootstrap() {
  // msal-browser v3+/msal-react v2+ require the client to be explicitly initialized (and any
  // pending redirect response processed) before loginRedirect/acquireTokenSilent/etc. can be
  // called - skipping this makes loginRedirect() throw silently, which looks like a no-op click.
  if (msalInstance) {
    await msalInstance.initialize();
    await msalInstance.handleRedirectPromise().catch((error) => {
      console.error('[MSAL] handleRedirectPromise failed', error);
    });
  }

  // The app came up fine - let a later deploy auto-reload again.
  setTimeout(clearReloadFlag, 10000);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root />
    </StrictMode>
  );
}

bootstrap();
