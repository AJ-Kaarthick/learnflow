import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ROUTES, routeHref } from "../router/useHashRoute";
import { shouldShowCopilot } from "../utils/copilotState";
import AppNav from "./AppNav";
import AuthPanel from "./AuthPanel";
import BackendStatus from "./BackendStatus";
import SettingsPanel from "./SettingsPanel";

// V3 Milestone 1 Phase 2: the minimal account-authentication control
// -- "Sign in" for a guest, or the account's email plus "Log out" for
// an authenticated user. Lives in TopBar for the same reason Settings
// already does (see this file's existing comment below): authentication
// state, like personalization, is app-wide chrome, not specific to
// any one page. Nothing renders here at all while identity is still
// loading (the brief moment before the first GET /identity/me
// resolves), rather than flashing a "Sign in" button that would
// immediately be replaced.
function AuthControl() {
  const { status, isAuthenticated, identity, logout } = useAuth();
  const [authPanelOpen, setAuthPanelOpen] = useState(false);

  if (status === "loading") return null;

  if (isAuthenticated) {
    return (
      <div className="flex items-center gap-2">
        <span className="hidden text-sm text-slate-600 sm:inline" title={identity.email}>
          {identity.email}
        </span>
        <button
          type="button"
          onClick={() => logout()}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset"
        >
          Log out
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAuthPanelOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset"
      >
        Sign in
      </button>
      {authPanelOpen && <AuthPanel onClose={() => setAuthPanelOpen(false)} />}
    </>
  );
}

// Persistent top bar for the app. Carries the title that previously
// lived in HomePage's <header>, plus BackendStatus (previously shown
// further down the page, next to the upload form) — both are
// app-wide, not specific to any one panel, so they live in the one
// piece of chrome visible no matter which page is showing.
//
// V2.1 Milestone 3 added the Settings entry point here for the same
// reason: personalization is app-wide. V2.4 Milestone 1 adds the
// top-level page nav (see AppNav) here too — LearnFlow's move from a
// single workspace to Home/Study/Chat/... pages makes "where am I,
// where can I go" an app-wide chrome concern the same way Settings
// already was, not something that belongs inside any one page.
function TopBar({ route, onOpenShortcuts, copilotOpen = false, onToggleCopilot }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const showCopilotButton = shouldShowCopilot(route);

  return (
    <header className="lf-glass-header sticky top-0 z-30 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-2.5 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <a
          href={routeHref(ROUTES.HOME)}
          className="group inline-flex shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          aria-label="LearnFlow Home"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-600 text-white shadow-xs transition-transform group-hover:scale-105"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5">
              <path
                d="M4.5 14.5C6.8 11.2 9.4 10.6 12 12.6C14.6 14.6 17.2 14 19.5 10.7"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M16.5 6.2L17.4 8.3L19.5 9.2L17.4 10.1L16.5 12.2L15.6 10.1L13.5 9.2L15.6 8.3L16.5 6.2Z"
                fill="currentColor"
              />
            </svg>
          </span>
          <h1 className="lf-display text-xl font-bold text-slate-900 sm:text-2xl">
            Learn<span className="text-accent-600">Flow</span>
          </h1>
        </a>
        <AppNav route={route} />
      </div>
      <div className="flex items-center gap-3">
        <BackendStatus />
        <AuthControl />
        {showCopilotButton && (
          <button
            type="button"
            onClick={() => onToggleCopilot?.()}
            aria-expanded={copilotOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset ${
              copilotOpen
                ? "border-accent-600 bg-accent-600 text-white"
                : "border-accent-300/80 bg-accent-50 text-accent-700 hover:bg-accent-100"
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
              <path
                d="M12 3l1.6 4.2L18 8.8l-4.4 1.6L12 14.6l-1.6-4.2L6 8.8l4.4-1.6L12 3Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M5 17.5a2.5 2.5 0 0 1 2.5-2.5H17a2.5 2.5 0 0 1 2.5 2.5v1a2.5 2.5 0 0 1-2.5 2.5H8.5L5 22.5v-5Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Copilot
          </button>
        )}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/80 bg-surface px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M11.078 2.25c-.917 0-1.699.663-1.85 1.567L9.05 4.889c-.02.12-.115.26-.297.348a7.493 7.493 0 0 0-.986.57c-.166.115-.334.126-.45.083L5.907 5.5a1.875 1.875 0 0 0-2.282.819l-.922 1.597a1.875 1.875 0 0 0 .432 2.385l.84.692c.095.078.17.229.154.43a7.598 7.598 0 0 0 0 1.139c.015.2-.059.352-.153.43l-.841.692a1.875 1.875 0 0 0-.432 2.385l.922 1.597a1.875 1.875 0 0 0 2.282.818l1.19-.416c.196-.077.318.043.45.107.301.184.639.409.986.57.183.088.278.228.297.349l.194 1.226c.121.885.897 1.548 1.837 1.548h1.844c.938 0 1.716-.663 1.837-1.548l.194-1.226c.02-.12.115-.26.297-.349a7.5 7.5 0 0 0 .986-.57c.166-.115.334-.126.45-.083l1.192.416c.895.313 1.917-.09 2.284-.818l.922-1.597a1.875 1.875 0 0 0-.432-2.385l-.84-.692c-.095-.078-.17-.229-.154-.43a7.598 7.598 0 0 0 0-1.139c-.015-.2.059-.352.153-.43l.841-.692c.708-.582.891-1.59.432-2.385l-.922-1.597a1.875 1.875 0 0 0-2.282-.818l-1.19.416c-.196.077-.318-.043-.45-.107a7.5 7.5 0 0 0-.986-.57c-.183-.088-.278-.228-.297-.349l-.194-1.226A1.875 1.875 0 0 0 12.921 2.25h-1.843ZM12 15.75a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Z"
              clipRule="evenodd"
            />
          </svg>
          Settings
        </button>
      </div>
      {settingsOpen && (
        <SettingsPanel onClose={() => setSettingsOpen(false)} onOpenShortcuts={onOpenShortcuts} />
      )}
    </header>
  );
}

export default TopBar;
