import { ROUTES, routeHref } from "../router/useHashRoute.js";
import { extractLearningPulseKPIs } from "../utils/homePulse.js";

function TargetMetricIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-3.5 w-3.5" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ClockMetricIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-3.5 w-3.5" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AccuracyMetricIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-3.5 w-3.5" aria-hidden="true">
      <path d="M4 19.5h16" strokeLinecap="round" />
      <path d="M7.5 16v-4.5M12 16V8.5M16.5 16v-6.5" strokeLinecap="round" />
    </svg>
  );
}

function CheckMetricIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-3.5 w-3.5" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.2l2.3 2.3 4.7-4.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * LearningPulseRibbon component.
 *
 * Renders the 4 canonical Home KPIs inside a compact 2x2 vertical-rail bento
 * panel with clean hairline dividers, monospace numeric readout, SVG icons,
 * loading skeleton, error retry state, and deep-link to Progress analytics.
 */
export default function LearningPulseRibbon({
  summary = null,
  schedules = null,
  loading = false,
  error = null,
  onRetry = null,
}) {
  const kpis = extractLearningPulseKPIs(summary, schedules);
  const hasOverdue = Boolean(kpis.overdueReviews.raw && kpis.overdueReviews.raw > 0);
  const isAccuracyAssessed = kpis.attemptAccuracy.value !== "--";

  return (
    <section
      aria-label="Learning Pulse"
      className="overflow-hidden rounded-2xl border border-slate-200/80 bg-surface shadow-xs"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-3.5">
        <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">
          Learning pulse
        </h2>
        <a
          href={routeHref(ROUTES.PROGRESS)}
          className="text-xs font-medium text-accent-700 transition-colors hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded"
        >
          View full analytics →
        </a>
      </div>

      {error ? (
        <div className="p-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700">
            <span>{error}</span>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 rounded-md bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      ) : loading ? (
        <div
          data-testid="learning-pulse-skeleton"
          className="grid grid-cols-2 gap-px bg-slate-200/70"
        >
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="animate-pulse bg-surface p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="h-3 w-20 rounded bg-slate-200" />
                <div className="h-6 w-6 rounded-lg bg-slate-200" />
              </div>
              <div className="h-7 w-14 rounded bg-slate-200" />
              <div className="h-3 w-24 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-px bg-slate-200/70">
          {/* Metric 1: Questions Attempted */}
          <div
            data-testid="kpi-questions-attempted"
            className="flex flex-col justify-between bg-surface p-4 transition-colors hover:bg-surface-subtle/40"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium leading-snug text-slate-500">
                {kpis.questionsAttempted.label}
              </span>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700">
                <TargetMetricIcon />
              </span>
            </div>
            <p className="lf-display mt-2.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {kpis.questionsAttempted.value}
            </p>
            <p
              className="mt-1 truncate text-[11px] text-slate-400"
              title={kpis.questionsAttempted.description}
            >
              {kpis.questionsAttempted.description}
            </p>
          </div>

          {/* Metric 2: Overdue Reviews */}
          <div
            data-testid="kpi-overdue-reviews"
            className="flex flex-col justify-between bg-surface p-4 transition-colors hover:bg-surface-subtle/40"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium leading-snug text-slate-500">
                {kpis.overdueReviews.label}
              </span>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${
                  hasOverdue
                    ? "border-amber-200 bg-amber-50 text-amber-700"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                <ClockMetricIcon />
              </span>
            </div>
            <p
              className={`lf-display mt-2.5 font-mono text-2xl font-bold tabular-nums ${
                hasOverdue ? "text-amber-600" : "text-slate-900"
              }`}
            >
              {kpis.overdueReviews.value}
            </p>
            <p
              className="mt-1 truncate text-[11px] text-slate-400"
              title={kpis.overdueReviews.description}
            >
              {kpis.overdueReviews.description}
            </p>
          </div>

          {/* Metric 3: Attempt Accuracy */}
          <div
            data-testid="kpi-attempt-accuracy"
            className="flex flex-col justify-between bg-surface p-4 transition-colors hover:bg-surface-subtle/40"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium leading-snug text-slate-500">
                {kpis.attemptAccuracy.label}
              </span>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-purple-200 bg-purple-50 text-purple-700">
                <AccuracyMetricIcon />
              </span>
            </div>
            <p
              className={`lf-display mt-2.5 font-mono text-2xl font-bold tabular-nums ${
                isAccuracyAssessed ? "text-emerald-600" : "text-slate-400"
              }`}
            >
              {kpis.attemptAccuracy.value}
            </p>
            <p
              className="mt-1 truncate text-[11px] text-slate-400"
              title={kpis.attemptAccuracy.description}
            >
              {kpis.attemptAccuracy.description}
            </p>
          </div>

          {/* Metric 4: Completed Sessions */}
          <div
            data-testid="kpi-completed-sessions"
            className="flex flex-col justify-between bg-surface p-4 transition-colors hover:bg-surface-subtle/40"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium leading-snug text-slate-500">
                {kpis.completedSessions.label}
              </span>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
                <CheckMetricIcon />
              </span>
            </div>
            <p className="lf-display mt-2.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {kpis.completedSessions.value}
            </p>
            <p
              className="mt-1 truncate text-[11px] text-slate-400"
              title={kpis.completedSessions.description}
            >
              {kpis.completedSessions.description}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
