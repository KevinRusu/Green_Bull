import type { Tone } from "@/lib/display";
import { sparklineGeometry } from "@/lib/sparkline";

// Drawing box in SVG units. The SVG keeps this 80:36 shape at any rendered size
// (it scales evenly), so the end dot stays round.
const WIDTH = 80;
const HEIGHT = 36;
const PAD = 3; // room for the end dot (radius 2.5) at the edges

/**
 * Whole class names (ADR 0005): Tailwind cannot see names built at runtime.
 * The dot uses the *-mark shades, tuned for marks rather than text (design section 5).
 */
const DOT_CLASS: Record<Tone, string> = {
  up: "fill-up-mark",
  down: "fill-down-mark",
  flat: "fill-ink-3",
  none: "fill-ink-3",
};

/**
 * A quiet grey line of recent closes whose end dot carries today's direction
 * (design section 4). Decorative: the tile prints the same facts as text,
 * so screen readers skip it (`aria-hidden`).
 */
export function Sparkline({
  values,
  tone,
}: {
  values: readonly number[];
  tone: Tone;
}) {
  const geometry = sparklineGeometry(values, WIDTH, HEIGHT, PAD);
  if (geometry === null) return null;
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      data-testid="sparkline"
      data-tone={tone}
      // 80 px wide in a roomy tile, 56 px when the tile (its @container) is narrower
      // than 15rem (the 5-tile strip at 1200 px), so the price and its tag still fit.
      className="h-auto w-14 shrink-0 @min-[15rem]:w-20"
    >
      {geometry.path && (
        <path
          d={geometry.path}
          fill="none"
          strokeWidth={1.25}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="stroke-ink-3"
        />
      )}
      <circle
        cx={geometry.end.x}
        cy={geometry.end.y}
        r={2.5}
        className={DOT_CLASS[tone]}
      />
    </svg>
  );
}
