import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider, MutationCache } from "@tanstack/react-query";
import { toast } from "./context";
import { formatErrorMessage } from "./api/client";
import "./index.css";
import { App } from "./App";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
  mutationCache: new MutationCache({
    onError: (error: any, _variables, _context, mutation) => {
      // If mutation explicitly suppresses global toast, skip
      if ((mutation.options as any)?.meta?.suppressToast) return;
      const title = (mutation.options as any)?.meta?.errorTitle || "Operation Error";
      toast.error(title, formatErrorMessage(error));
    },
  }),
});

const LOCKED_BROWSER_PATH = "/doez";
const ACTIVE_ROUTE_KEY = "doez_active_route";

function getInitialRoute(): string {
  const raw = window.location.pathname + window.location.search + window.location.hash;
  if (
    window.location.pathname &&
    window.location.pathname !== "/" &&
    window.location.pathname !== LOCKED_BROWSER_PATH
  ) {
    return raw;
  }
  return sessionStorage.getItem(ACTIVE_ROUTE_KEY) || "/";
}

const initialRoute = getInitialRoute();
if (window.location.pathname !== LOCKED_BROWSER_PATH || window.location.search || window.location.hash) {
  window.history.replaceState(null, "", LOCKED_BROWSER_PATH);
}

const BrowserUrlLock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const current = `${location.pathname}${location.search}${location.hash}`;
    sessionStorage.setItem(ACTIVE_ROUTE_KEY, current);
    if (window.location.pathname !== LOCKED_BROWSER_PATH || window.location.search || window.location.hash) {
      window.history.replaceState(null, "", LOCKED_BROWSER_PATH);
    }
  }, [location]);

  useEffect(() => {
    const onNavigate = (e: Event) => {
      const to = (e as CustomEvent<{ to?: string }>).detail?.to;
      if (to && `${location.pathname}${location.search}` !== to) {
        navigate(to, { replace: true });
      }
    };
    window.addEventListener("cbs:navigate", onNavigate);
    return () => window.removeEventListener("cbs:navigate", onNavigate);
  }, [navigate, location.pathname, location.search]);

  return <>{children}</>;
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <BrowserUrlLock>
          <App />
        </BrowserUrlLock>
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>
);
