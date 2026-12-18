# Design: Doez CBS

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: modern-minimal
- Shape of the first page: app screen
- Theme: brand (vibe: "institutional enterprise core banking in cool slate and cobalt #1d4ed8")
- Axes: light / grotesk-sans / chromatic-blue · posture: restrained

## Tokens
`tokens.css` is the source of truth. The roles:
```css
:root {
  --color-paper: #ffffff;
  --color-paper-2: #ffffff;
  --color-paper-3: #f8fafc;
  --color-ink: oklch(18% 0.025 258);
  --color-ink-2: oklch(34% 0.022 258);
  --color-muted: oklch(47% 0.018 258);
  --color-rule: oklch(89.5% 0.008 250);
  --color-rule-2: oklch(82% 0.012 250);
  --color-accent: #1d4ed8;
  --color-accent-deep: #1e3a8a;
  --color-accent-ink: oklch(98.5% 0.004 250);
  --color-focus: #1d4ed8;
  --color-chrome: oklch(21% 0.045 258);
  --color-chrome-2: oklch(26% 0.045 258);
  --color-chrome-ink: oklch(97% 0.006 250);
  --color-chrome-muted: oklch(76% 0.018 250);
  --font-display: "Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-body: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-outlier: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --radius-card: 10px;
  --radius-pill: 999px;
  --rule-hair: 1px;
  --shadow-card: 0 1px 2px oklch(18% 0.025 258 / 0.05);
}
```
The spacing scale, the type scale, dark mode (`.dark`), the easings, and the durations live in `frontend/doez/src/tokens.css`.

## Controls
- Primary: solid `--color-accent` (`#1d4ed8`) with `--color-accent-ink` · `8px` radius · `36px` standard height (`32px` compact, `40px` large)
- Secondary: `--color-paper-2` surface with `1px solid var(--color-rule-2)` · same radius and height
- Icons: `lucide-react` exclusively, sized `16px`–`20px` in `currentColor`; zero emoji icons.

## Motion
- Character: brisk (`--dur-micro: 120ms`, `--dur-short: 220ms`, `--ease-out`); state feedback only, no decorative motion; under `prefers-reduced-motion: reduce` all durations collapse to `0.01ms`.

## Exports
`frontend/doez/src/tokens.css` and `frontend/doez/src/base.css` with Tailwind v4 `@theme static` integration.
