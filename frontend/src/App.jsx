import { Suspense, lazy } from "react";
import AppShell from "./components/AppShell";
import IntroSplash from "./components/IntroSplash";
import HomePage from "./pages/HomePage";
import { ROUTES, useHashRoute } from "./router/useHashRoute";

const StudyPage = lazy(() => import("./pages/StudyPage"));
const ChatPage = lazy(() => import("./pages/ChatPage"));
const RevisionPage = lazy(() => import("./pages/RevisionPage"));
const ProgressPage = lazy(() => import("./pages/ProgressPage"));

// V2.4 Milestone 1: LearnFlow's top-level route switch. Each page owns
// its own state and layout. Secondary workspaces are code-split via
// React.lazy while HomePage stays eager for instant first paint.
function App() {
  const route = useHashRoute();

  return (
    <>
      <IntroSplash />
      <AppShell route={route}>
        <Suspense
          fallback={
            <div
              className="flex flex-1 items-center justify-center bg-surface p-8 text-sm text-slate-500"
              role="status"
              aria-live="polite"
            >
              Loading workspace...
            </div>
          }
        >
          {route === ROUTES.STUDY && <StudyPage />}
          {route === ROUTES.CHAT && <ChatPage />}
          {route === ROUTES.REVISION && <RevisionPage />}
          {route === ROUTES.PROGRESS && <ProgressPage />}
          {route === ROUTES.HOME && <HomePage />}
        </Suspense>
      </AppShell>
    </>
  );
}

export default App;
