import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

/**
 * Theme = a thin mapping onto src/app/tokens.css. Every color resolves to a
 * CSS variable (RGB triplet), so opacity modifiers keep working and dark mode
 * is a variable swap. Do not add raw hex values here — add a token first.
 */
const rgb = (v: string) => `rgb(var(${v}) / <alpha-value>)`;

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  // Dark styles only ever apply via an explicit class — never the OS setting.
  darkMode: ["class"],
  theme: {
    extend: {
      fontFamily: {
        // One grotesk — Inter (rsms.me; variable when supported).
        sans: ["var(--font-sans)"],
        // Mono is for numerics: tooltips, IDs, keycaps.
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        // The scale: nothing above 14px except KPI numbers and page titles.
        micro: ["11px", { lineHeight: "16px" }], // deltas, axes, meta
        caption: ["12px", { lineHeight: "16px" }], // captions, footers
        body: ["13px", { lineHeight: "20px" }], // tables, nav, general
        card: ["14px", { lineHeight: "20px" }], // card labels, inputs
        title: ["26px", { lineHeight: "32px", letterSpacing: "-0.02em" }],
        display: ["32px", { lineHeight: "36px", letterSpacing: "-0.03em" }],
      },
      letterSpacing: {
        tight: "-0.01em", // body/UI baseline (Open Runde runs a touch wide)
        tighter: "-0.02em", // page headings
        tightest: "-0.03em", // KPI numerals
        eyebrow: "0.06em", // sidebar groups, uppercase labels
      },
      colors: {
        // Surfaces
        desk: rgb("--desk"),
        surface: rgb("--surface"),
        recess: rgb("--recess"),
        canvas: rgb("--recess"), // legacy alias — pages using bg-canvas get the recess
        subtle: rgb("--subtle"),
        elevated: rgb("--elevated"),
        // Fixed-alpha interaction washes (no opacity modifiers on these).
        hover: "var(--hover)",
        "hover-strong": "var(--hover-strong)",
        track: "var(--track)",
        "seg-track": "var(--seg-track)",
        // Lines — one hairline weight, app-wide
        line: {
          DEFAULT: rgb("--line"),
          strong: rgb("--line-strong"),
        },
        // Text
        ink: rgb("--ink"),
        muted: rgb("--muted"),
        faint: rgb("--faint"),
        // Controls — the near-black primary; accent stays out of buttons
        control: {
          DEFAULT: rgb("--control"),
          hover: rgb("--control-hover"),
          press: rgb("--control-press"),
        },
        // Accent — ONE hue (brand blue), spent on data and state
        accent: {
          50: rgb("--accent-50"),
          100: rgb("--accent-100"),
          200: rgb("--accent-200"),
          300: rgb("--accent-300"),
          400: rgb("--accent-400"),
          500: rgb("--accent-500"),
          600: rgb("--accent-600"),
          700: rgb("--accent-700"),
          DEFAULT: rgb("--accent-500"),
          fg: rgb("--surface"),
          soft: rgb("--accent-50"),
        },
        // Status set — {tint, text} pairs
        success: { tint: rgb("--success-tint"), text: rgb("--success-text") },
        warning: { tint: rgb("--warning-tint"), text: rgb("--warning-text") },
        danger: { tint: rgb("--danger-tint"), text: rgb("--danger-text") },
        info: { tint: rgb("--info-tint"), text: rgb("--info-text") },
        neutraltone: {
          tint: rgb("--neutral-tint"),
          text: rgb("--neutral-text"),
        },
        // The brand mark's own color — the wordmark and nothing else
        logo: rgb("--logo"),
        // Brand red #FF4835 — funnel exits + danger fills only
        signal: {
          50: rgb("--signal-50"),
          100: rgb("--signal-100"),
          200: rgb("--signal-200"),
          300: rgb("--signal-300"),
          400: rgb("--signal-400"),
          500: rgb("--signal-500"),
          600: rgb("--signal-600"),
          700: rgb("--signal-700"),
          DEFAULT: rgb("--signal-500"),
          fg: rgb("--surface"),
          soft: rgb("--signal-50"),
        },
        // The Row funnel scale — data encoding, never decoration
        funnel: {
          replied: rgb("--funnel-replied"),
          clicked: rgb("--funnel-clicked"),
          opened: rgb("--funnel-opened"),
          sent: rgb("--funnel-sent"),
          queued: rgb("--funnel-queued"),
          exited: rgb("--funnel-exited"),
        },
        // shadcn/ui semantic names, skinned by the same tokens so generated
        // components inherit the quiet console. (shadcn's `accent`/`muted`
        // collide with ours — generated files are patched to bg-hover /
        // text-muted instead.)
        border: rgb("--line"),
        input: rgb("--line"),
        ring: rgb("--accent-500"),
        background: rgb("--surface"),
        foreground: rgb("--ink"),
        primary: { DEFAULT: rgb("--control"), foreground: rgb("--surface") },
        secondary: { DEFAULT: rgb("--subtle"), foreground: rgb("--ink") },
        destructive: {
          DEFAULT: rgb("--danger-text"),
          foreground: rgb("--surface"),
        },
        popover: { DEFAULT: rgb("--elevated"), foreground: rgb("--ink") },
        // NOTE: no `card` color — it would collide with the fontSize token
        // `text-card`. shadcn components that want bg-card use bg-surface.
      },
      // A bare `border` class gets the hairline — one border weight, app-wide.
      borderColor: {
        DEFAULT: "rgb(var(--line) / 1)",
      },
      borderRadius: {
        // 6 pills · 8 controls · 12 cards · 16 shell (Tailwind: md/lg/xl/2xl)
        md: "6px",
        lg: "8px",
        xl: "12px",
        "2xl": "16px",
      },
      boxShadow: {
        // Elevation is reserved for things that genuinely float.
        none: "var(--shadow-none)",
        xs: "var(--shadow-hairline)",
        card: "var(--shadow-hairline)",
        segment: "var(--shadow-segment)",
        shell: "var(--shadow-shell)",
        pop: "var(--shadow-pop)",
        bar: "var(--shadow-bar)",
        // Legacy names — flattened to the quiet scale so old call sites calm down.
        raise: "var(--shadow-hairline)",
        glow: "var(--shadow-hairline)",
        "glow-sm": "var(--shadow-hairline)",
      },
      transitionTimingFunction: {
        quiet: "var(--ease)",
      },
      transitionDuration: {
        fast: "120ms",
        DEFAULT: "160ms",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.98) translateY(-4px)" },
          to: { opacity: "1", transform: "scale(1) translateY(0)" },
        },
        "toast-in": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "bar-in": {
          from: { opacity: "0", transform: "translate(-50%, 6px)" },
          to: { opacity: "1", transform: "translate(-50%, 0)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
        "pulse-glow": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
      },
      animation: {
        // 120–180ms, one easing. Nothing bounces, nothing springs.
        "fade-in": "fade-in 160ms var(--ease) both",
        "fade-up": "fade-up 180ms var(--ease) both",
        "scale-in": "scale-in 140ms var(--ease) both",
        "toast-in": "toast-in 150ms var(--ease) both",
        "bar-in": "bar-in 150ms var(--ease) both",
        shimmer: "shimmer 1.6s infinite",
        "pulse-glow": "pulse-glow 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [animate],
} satisfies Config;
