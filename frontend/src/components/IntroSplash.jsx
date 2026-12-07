import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { usePersonalization } from "../context/PersonalizationContext";
import { markIntroSeen, shouldShowIntro } from "../utils/introState";
import FlowMascot from "./FlowMascot";

const STAGE_2_MS = 1500;
const STAGE_3_MS = 3100;
const MIN_BOOT_MS = 4400;
const MAX_BOOT_MS = 7000;
const FADE_DURATION_MS = 500;

const BOOT_STATUS_MESSAGES = [
  "Initializing workspace...",
  "Preparing your study library...",
  "Entering flow...",
];

function osPrefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * IntroSplash — once-per-session workspace initialization reveal synced to
 * both minimum boot presentation (~4.4s) and auth restoration (`authStatus`),
 * with a 7s failsafe ceiling so offline backends never trap the UI.
 */
function IntroSplash() {
  const { animations } = usePersonalization();
  const { status: authStatus } = useAuth();
  const [visible, setVisible] = useState(() =>
    shouldShowIntro({
      animations,
      prefersReducedMotion: osPrefersReducedMotion(),
    })
  );
  const [bootStage, setBootStage] = useState(0);
  const [minElapsed, setMinElapsed] = useState(false);
  const [maxWaitReached, setMaxWaitReached] = useState(false);
  const [exiting, setExiting] = useState(false);

  const startedAtRef = useRef(null);

  useEffect(() => {
    if (!visible) return undefined;

    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }

    // Persist immediately so route switches, same-tab reloads, or StrictMode
    // remounts will not replay the boot intro in the same tab session.
    markIntroSeen();

    const elapsed = Date.now() - startedAtRef.current;

    const stage2Timer = window.setTimeout(() => {
      setBootStage((current) => Math.max(current, 1));
    }, Math.max(0, STAGE_2_MS - elapsed));

    const stage3Timer = window.setTimeout(() => {
      setBootStage((current) => Math.max(current, 2));
    }, Math.max(0, STAGE_3_MS - elapsed));

    const minTimer = window.setTimeout(() => {
      setMinElapsed(true);
    }, Math.max(0, MIN_BOOT_MS - elapsed));

    const maxCapTimer = window.setTimeout(() => {
      setMaxWaitReached(true);
    }, Math.max(0, MAX_BOOT_MS - elapsed));

    return () => {
      window.clearTimeout(stage2Timer);
      window.clearTimeout(stage3Timer);
      window.clearTimeout(minTimer);
      window.clearTimeout(maxCapTimer);
    };
  }, [visible]);

  useEffect(() => {
    const readyToExit = visible && ((minElapsed && authStatus !== "loading") || maxWaitReached);
    if (!readyToExit) return undefined;

    setExiting(true);
    const unmountTimer = window.setTimeout(() => {
      setVisible(false);
    }, FADE_DURATION_MS);

    return () => {
      window.clearTimeout(unmountTimer);
    };
  }, [visible, minElapsed, authStatus, maxWaitReached]);

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LearnFlow workspace initialization"
      className={`lf-ambient-canvas fixed inset-0 z-50 flex flex-col items-center justify-center px-6 ${
        exiting ? "lf-intro-exit pointer-events-none" : ""
      }`}
    >
      {/* Soft centered accent spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full opacity-25 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, var(--color-accent-400) 0%, var(--color-accent-600) 45%, transparent 72%)",
        }}
      />

      {/* Center brand stage */}
      <div className="lf-intro-fade-in relative flex flex-col items-center text-center">
        <FlowMascot mood="welcome" size="xl" />

        <h1 className="lf-display mt-4 text-3xl font-extrabold text-slate-900 sm:text-4xl">
          Learn<span className="text-accent-600">Flow</span>
        </h1>

        <p className="mt-1.5 text-sm font-medium text-slate-600 sm:text-base">
          Where you learn in flow.
        </p>

        {/* Smooth 4.4s accent boot progress bar */}
        <div
          aria-hidden="true"
          className="mt-6 h-1.5 w-44 overflow-hidden rounded-full bg-slate-200/80 shadow-2xs"
        >
          <div className="lf-boot-progress h-full rounded-full bg-gradient-to-r from-accent-500 via-accent-600 to-accent-400" />
        </div>

        {/* Evolving workspace initialization status */}
        <p
          role="status"
          aria-live="polite"
          className="mt-3 text-xs font-medium tracking-wide text-slate-500"
        >
          {BOOT_STATUS_MESSAGES[bootStage]}
        </p>
      </div>
    </div>
  );
}

export default IntroSplash;
