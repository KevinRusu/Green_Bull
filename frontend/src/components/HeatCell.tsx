import type { Quote } from "@/lib/api/overview";
import { HEAT_CLASS, heatCell } from "@/lib/heat";

/**
 * One cell of the sector heat grid: ticker and signed change, filled by heat bin
 * (design sections 4 and 5). All rules live in heatCell(); this only draws.
 *
 * - The visible text is hidden from screen readers, which get one phrase
 *   instead ("XOM −2.00 %, Close 9 Dec"): without it "—" is read as "dash"
 *   and the stale mark would not be read at all. The same phrase is the tooltip.
 * - `etf`: the sector ETF's cell gets a light inner left edge, which sets the
 *   ETF column apart from the stocks.
 */
export function HeatCell({
  quote,
  etf = false,
}: {
  quote: Quote;
  etf?: boolean;
}) {
  const cell = heatCell(quote);
  const { fill, label } = HEAT_CLASS[cell.bin];
  return (
    <td
      title={cell.label}
      className={`relative rounded-panel border px-1 @3xl:px-1.5 ${fill} ${label}`}
    >
      {etf && (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-0.5 rounded-l-panel bg-white/40"
        />
      )}
      <span aria-hidden className="flex items-baseline justify-between gap-0.5">
        <span className="min-w-0 truncate font-condensed text-cell font-semibold">
          {quote.symbol}
        </span>
        <span className="shrink-0 text-cell tabular-nums">{cell.text}</span>
      </span>
      {cell.staleTag && <StaleMark className="absolute top-0 right-0" />}
      <span className="sr-only">{cell.label}</span>
    </td>
  );
}

/**
 * The corner mark of a value that is the last stored close, not a live price.
 * Drawn in the cell's label colour (`currentColor`), which already contrasts
 * with every fill. Also used in the legend.
 */
export function StaleMark({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 6 6"
      className={`size-1.5 rounded-tr-panel ${className}`}
    >
      <path d="M0 0H6V6Z" fill="currentColor" />
    </svg>
  );
}
