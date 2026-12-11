"use client";

import { useOverview } from "@/lib/api/overview";
import { HEAT_CLASS, heatCell, type HeatBin } from "@/lib/heat";
import { HeatCell, StaleMark } from "./HeatCell";

/** Screen-reader column heads; a visible head row would cost a grid row of height. */
const COLUMN_HEADS = [
  "Sector ETF",
  "Largest stock",
  "2nd largest",
  "3rd largest",
  "4th largest",
  "5th largest",
];

/** The legend's bins, in order, with the design's labels (section 5). */
const LEGEND: { bin: HeatBin; text: string }[] = [
  { bin: "down-3", text: "≤ −2" },
  { bin: "down-2", text: "−2 to −1" },
  { bin: "down-1", text: "−1 to −¼" },
  { bin: "flat", text: "±¼" },
  { bin: "up-1", text: "¼ to 1" },
  { bin: "up-2", text: "1 to 2" },
  { bin: "up-3", text: "≥ 2" },
  { bin: "none", text: "no data" },
];

/**
 * "Sectors and their largest stocks" (design section 3): 11 rows in the API's
 * (watchlist, GICS) order, each the sector ETF plus its largest stocks, then the
 * bin legend.
 *
 * A real <table>: a screen reader announces the sector (row head) and the column
 * with each cell, and can move by row or column. The rows share the panel's
 * height (`h-full` on the table), so the grid fills its box without scrolling.
 * In the narrow panel at 1200 px, sector names take 2 lines at 11 px, which fit
 * the ~31 px row (at 12 px they would stretch their rows and squeeze the
 * others); wider than 48rem (`@3xl`) they get one line at 12 px in a wider
 * column. Cell padding shrinks there too; the numbers never shrink.
 */
export function SectorsPanel() {
  const { data, isError } = useOverview();

  if (!data) {
    // First load only: later refetches keep the old data on screen (ADR 0006).
    return (
      <p className="flex h-full items-center text-cell text-ink-3">
        {isError ? "No prices: the API is unreachable." : "Loading prices…"}
      </p>
    );
  }

  const anyStale = data.sectors.some((sector) =>
    [sector, ...sector.stocks].some((quote) => heatCell(quote).staleTag),
  );

  return (
    <div className="flex h-full flex-col gap-1.5">
      <div className="min-h-0 flex-1">
        <table className="h-full w-full table-fixed border-separate border-spacing-0.5">
          <colgroup>
            <col className="w-24 @3xl:w-36" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="sr-only">
                Sector
              </th>
              {COLUMN_HEADS.map((head) => (
                <th key={head} scope="col" className="sr-only">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.sectors.map((sector) => (
              <tr key={sector.symbol}>
                <th
                  scope="row"
                  title={sector.name}
                  className="pr-1.5 text-left font-condensed text-meta leading-tight font-medium text-ink-2 @3xl:text-cell"
                >
                  {/* A fixed 28 px box, one line or two: the table shares spare height
                      in proportion to each row's content, so equal content keeps
                      the rows equal. */}
                  <span className="flex h-7 items-center">
                    <span className="line-clamp-2 @3xl:line-clamp-1">
                      {sector.name}
                    </span>
                  </span>
                </th>
                <HeatCell quote={sector} etf />
                {sector.stocks.map((stock) => (
                  <HeatCell key={stock.symbol} quote={stock} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Legend anyStale={anyStale} />
    </div>
  );
}

/** Bin swatches with their ranges; the stale mark's key only when a cell has one. */
function Legend({ anyStale }: { anyStale: boolean }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-meta">
      <span className="mr-1 text-ink-3">Change %</span>
      <ul aria-label="Heat colour key" className="flex flex-wrap gap-1">
        {LEGEND.map(({ bin, text }) => (
          <li
            key={bin}
            className={`rounded-panel border px-1.5 tabular-nums ${HEAT_CLASS[bin].fill} ${HEAT_CLASS[bin].label}`}
          >
            {text}
          </li>
        ))}
      </ul>
      {anyStale && (
        <span className="ml-2 flex items-center gap-1 text-ink-2">
          <StaleMark className="text-ink-2" />
          last close, not live
        </span>
      )}
    </div>
  );
}
