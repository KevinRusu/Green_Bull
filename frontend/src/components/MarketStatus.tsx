"use client";

import { useOverview } from "@/lib/api/overview";
import { freshnessText, notesLabel } from "@/lib/display";
import { useNow } from "@/lib/useNow";

const NOTES_POPOVER_ID = "data-notes";

/**
 * Top-line status (design sections 2 and 4): how fresh the prices are, whether the
 * API answers, and a button that opens the API's data notes.
 *
 * Freshness is neutral text for now. "Delayed" vs "Market closed" needs the market
 * session, which the API does not serve yet (ADR 0006).
 */
export function MarketStatus() {
  const { data, isPending, isError } = useOverview();
  const now = useNow();

  const label = data ? notesLabel(data.notes.length) : null;

  return (
    <>
      {isPending && !isError && (
        <p className="text-ink-3">Connecting to the API…</p>
      )}
      {data && now && (
        <p className="text-ink-2 tabular-nums">
          {freshnessText(data.as_of, now)}
        </p>
      )}
      {isError && (
        <p role="status" className="text-warn">
          ⚠ <strong className="font-semibold">API unreachable.</strong>{" "}
          {data ? "Showing the last data; retrying." : "Retrying."}
        </p>
      )}
      {data && label && (
        <>
          <button
            type="button"
            popoverTarget={NOTES_POPOVER_ID}
            className="ml-auto rounded-panel border border-warn/40 px-2 py-0.5 text-warn hover:bg-panel-2"
          >
            ⚠ {label}
          </button>
          {/* Native popover: Escape and clicking outside close it, no extra JS.
              Notes are rendered as plain text (React escapes them), never as HTML. */}
          <div
            id={NOTES_POPOVER_ID}
            popover="auto"
            aria-label="Data notes"
            className="inset-auto top-(--topline-height) right-(--grid-pad-x) m-0 max-w-md rounded-panel border border-line bg-panel-2 p-3 text-ink shadow-lg"
          >
            <ul className="flex list-disc flex-col gap-1.5 pl-4">
              {data.notes.map((note, k) => (
                <li key={k}>{note}</li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}

/** The footer's data source: the API's own `data_source` text, verbatim. */
export function DataSource() {
  const { data } = useOverview();
  return (
    <p className="min-w-0 truncate" title={data?.data_source}>
      {data?.data_source ?? "No data source connected."}
    </p>
  );
}
