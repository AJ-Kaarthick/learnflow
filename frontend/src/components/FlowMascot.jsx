import { useId } from "react";

const SIZE_CLASSES = {
  xs: "h-7 w-7",
  sm: "h-10 w-10",
  md: "h-14 w-14",
  lg: "h-20 w-20",
  xl: "h-28 w-28",
};

/**
 * FlowMascot — LearnFlow's lightweight, theme-aware inline SVG study companion.
 * Uses CSS custom properties (`--color-accent-*`, `--color-surface`) so it adapts
 * cleanly across Light/Dark themes and all 4 accent palettes with zero raster assets.
 */
function FlowMascot({
  mood = "welcome",
  size = "md",
  animate = true,
  className = "",
  ariaLabel,
}) {
  const uid = useId().replace(/:/g, "");
  const bodyGradId = `flow-body-${uid}`;
  const auraGradId = `flow-aura-${uid}`;
  const sparkGradId = `flow-spark-${uid}`;

  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const floatClass = animate ? "lf-float" : "";
  const sparkClass = animate ? "lf-spark-pulse" : "";

  const accessibilityProps = ariaLabel
    ? { role: "img", "aria-label": ariaLabel }
    : { "aria-hidden": "true" };

  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 select-none ${sizeClass} ${floatClass} ${className}`.trim()}
      {...accessibilityProps}
    >
      <defs>
        <radialGradient id={auraGradId} cx="50%" cy="54%" r="50%">
          <stop offset="0%" stopColor="var(--color-accent-400)" stopOpacity="0.28" />
          <stop offset="70%" stopColor="var(--color-accent-500)" stopOpacity="0.08" />
          <stop offset="100%" stopColor="var(--color-accent-500)" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={bodyGradId} x1="28" y1="24" x2="92" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--color-accent-400)" />
          <stop offset="55%" stopColor="var(--color-accent-500)" />
          <stop offset="100%" stopColor="var(--color-accent-600)" />
        </linearGradient>

        <linearGradient id={sparkGradId} x1="50" y1="8" x2="70" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--color-accent-200)" />
          <stop offset="100%" stopColor="var(--color-accent-500)" />
        </linearGradient>
      </defs>

      {/* Soft lantern aura */}
      <circle cx="60" cy="64" r="50" fill={`url(#${auraGradId})`} />

      {/* Grounding soft shadow */}
      <ellipse cx="60" cy="107" rx="26" ry="4.5" fill="var(--color-accent-600)" opacity="0.16" />

      {/* Floating spark crown */}
      <g className={sparkClass}>
        <path
          d="M60 11L63.2 19.8L72 23L63.2 26.2L60 35L56.8 26.2L48 23L56.8 19.8L60 11Z"
          fill={`url(#${sparkGradId})`}
        />
        <circle cx="60" cy="23" r="2.2" fill="var(--color-surface)" opacity="0.9" />
      </g>

      {/* Celebrate bonus sparkles */}
      {mood === "celebrate" && (
        <g className={sparkClass}>
          <path
            d="M23 36L25 40.5L29.5 42.5L25 44.5L23 49L21 44.5L16.5 42.5L21 40.5L23 36Z"
            fill="var(--color-accent-400)"
          />
          <path
            d="M97 34L99 38.5L103.5 40.5L99 42.5L97 47L95 42.5L90.5 40.5L95 38.5L97 34Z"
            fill="var(--color-accent-400)"
          />
          <circle cx="30" cy="24" r="2" fill="var(--color-accent-300)" />
          <circle cx="91" cy="25" r="2" fill="var(--color-accent-300)" />
        </g>
      )}

      {/* Thinking curiosity dots */}
      {mood === "thinking" && (
        <g fill="var(--color-accent-400)">
          <circle cx="94" cy="36" r="2.4" opacity="0.7" />
          <circle cx="101" cy="28" r="3.4" opacity="0.9" />
        </g>
      )}

      {/* Stylized owl-ear / page-corner tufts */}
      <path
        d="M34 48C29 37 32 30 41 35L47 41L34 48Z"
        fill="var(--color-accent-600)"
      />
      <path
        d="M86 48C91 37 88 30 79 35L73 41L86 48Z"
        fill="var(--color-accent-600)"
      />

      {/* Open-book spirit wings */}
      <path
        d="M27 65C18 68 18 82 28 87C31 88.5 34 86 35 82L34 65H27Z"
        fill="var(--color-accent-500)"
        opacity="0.88"
      />
      <path
        d="M93 65C102 68 102 82 92 87C89 88.5 86 86 85 82L86 65H93Z"
        fill="var(--color-accent-500)"
        opacity="0.88"
      />

      {/* Rounded lantern-owl body */}
      <rect
        x="28"
        y="36"
        width="64"
        height="64"
        rx="30"
        fill={`url(#${bodyGradId})`}
        stroke="var(--color-accent-200)"
        strokeWidth="1.5"
        strokeOpacity="0.65"
      />

      {/* Glowing inner face shield */}
      <rect
        x="35"
        y="46"
        width="50"
        height="42"
        rx="21"
        fill="var(--color-surface)"
      />

      {/* Subtle open-book belly emblem at base */}
      <path
        d="M46 93C50 90.5 55.5 91 60 93.5C64.5 91 70 90.5 74 93"
        stroke="var(--color-accent-200)"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.9"
      />

      {/* Warm cheek highlights */}
      <ellipse cx="43.5" cy="72" rx="4.2" ry="2.5" fill="var(--color-accent-400)" opacity="0.28" />
      <ellipse cx="76.5" cy="72" rx="4.2" ry="2.5" fill="var(--color-accent-400)" opacity="0.28" />

      {/* Expressive eyes by mood */}
      {mood === "celebrate" ? (
        <g stroke="var(--color-slate-800)" strokeWidth="2.8" strokeLinecap="round">
          <path d="M43.5 64.5C45.5 60 50.5 60 52.5 64.5" />
          <path d="M67.5 64.5C69.5 60 74.5 60 76.5 64.5" />
        </g>
      ) : (
        <g>
          {/* Left eye */}
          <circle
            cx="48"
            cy={mood === "thinking" ? 62 : 63}
            r="4.6"
            fill="var(--color-slate-800)"
          />
          <circle
            cx="49.6"
            cy={mood === "thinking" ? 60.2 : 61.2}
            r="1.6"
            fill="#ffffff"
          />

          {/* Right eye */}
          <circle cx="72" cy="63" r="4.6" fill="var(--color-slate-800)" />
          <circle cx="73.6" cy="61.2" r="1.6" fill="#ffffff" />

          {/* Focus glasses + calm brow */}
          {mood === "focus" && (
            <g stroke="var(--color-accent-600)" strokeWidth="1.9" fill="none">
              <circle cx="48" cy="63" r="7.8" />
              <circle cx="72" cy="63" r="7.8" />
              <path d="M55.8 63H64.2" strokeLinecap="round" />
              <path d="M43 53.5L52 55" strokeLinecap="round" stroke="var(--color-slate-700)" strokeWidth="1.8" />
              <path d="M77 53.5L68 55" strokeLinecap="round" stroke="var(--color-slate-700)" strokeWidth="1.8" />
            </g>
          )}

          {/* Thinking brow */}
          {mood === "thinking" && (
            <g stroke="var(--color-slate-700)" strokeWidth="1.9" strokeLinecap="round">
              <path d="M43 54.5C45.5 52 49.5 52 52 54" />
              <path d="M68 55.5H76" />
            </g>
          )}
        </g>
      )}

      {/* Expressive beak / mouth */}
      {mood === "celebrate" ? (
        <path
          d="M54.5 71C56.5 76.5 63.5 76.5 65.5 71Z"
          fill="var(--color-accent-500)"
          stroke="var(--color-accent-600)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      ) : mood === "thinking" ? (
        <circle cx="62" cy="73.5" r="2.1" fill="var(--color-accent-500)" />
      ) : mood === "idle" ? (
        <path
          d="M56.5 72.5C58.5 74 61.5 74 63.5 72.5"
          stroke="var(--color-accent-600)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M55.5 71.5C57.8 75 62.2 75 64.5 71.5"
          stroke="var(--color-accent-600)"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export default FlowMascot;
