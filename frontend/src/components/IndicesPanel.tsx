"use client";

import { useOverview, type Quote } from "@/lib/api/overview";
import { changeText, priceDisplay, type Tone } from "@/lib/display";
import { sparklineValues } from "@/lib/sparkline";
import { Sparkline } from "./Sparkline";

/** Whole class names (ADR 0005). Flat is grey; "none" (no data) is the dimmest. */
const CHANGE_CLASS: Record<Tone, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink-2",
  none: "text-ink-3",
};

/**
 * The "Major indices" panel (design section 3): one tile per index ETF from
 * /api/market/overview, then VIX.
 *
 * VIX is end-of-day data the API does not serve yet (FRED or CBOE later, design
 * section 8). Its tile is shown as "not connected" so the strip already has the
 * design's five tiles, and filling it later changes no layout.
 */
export function IndicesPanel() {
  const { data, isError } = useOverview();

  if (!data) {
    // First load only: later refetches keep the old data on screen (ADR 0006).
    return (
      <p className="flex h-full items-center px-3 text-cell text-ink-3">
        {isError ? "No prices: the API is unreachable." : "Loading prices…"}
      </p>
    );
  }

  return (
    <ul className="grid h-full grid-cols-5 divide-x divide-line">
      {data.indices.map((quote) => (
        <IndexTile key={quote.symbol} quote={quote} />
      ))}
      <VixTile />
    </ul>
  );
}

function IndexTile({ quote }: { quote: Quote }) {
  const price = priceDisplay(quote);
  const change = changeText(quote.change_pct);
  return (
    <li
      aria-label={quote.name}
      className="@container flex min-w-0 items-center gap-2 px-3"
    >
      <div className="min-w-0 flex-1">
        <p
          className="truncate text-cell text-ink-2"
          title={`${quote.name} (${quote.symbol})`}
        >
          {quote.name}
        </p>
        <p
          className={`text-price font-semibold tabular-nums ${price.dimmed ? "text-ink-2" : "text-ink"}`}
        >
          {price.text}
        </p>
        {/* The tag sits on the small change line, not next to the 20 px price:
            at 1200 px a tile has no room for price, tag and sparkline in one row. */}
        <p className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span
            className={`text-cell tabular-nums ${CHANGE_CLASS[change.tone]}`}
          >
            {change.text}
          </span>
          {price.tag && (
            <span className="rounded-panel border border-line px-1 text-meta text-ink-2">
              {price.tag}
            </span>
          )}
        </p>
      </div>
      <Sparkline values={sparklineValues(quote)} tone={change.tone} />
    </li>
  );
}

function VixTile() {
  return (
    <li
      aria-label="VIX (volatility)"
      className="flex min-w-0 items-center px-3"
    >
      <div className="min-w-0">
        <p className="truncate text-cell text-ink-2">VIX (volatility)</p>
        <p className="text-price font-semibold text-ink-3">—</p>
        <p className="truncate text-meta text-ink-3">
          End of day; source not connected yet
        </p>
      </div>
    </li>
  );
}
