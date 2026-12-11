import type { ReactNode } from "react";
import { DataSource } from "@/components/MarketStatus";

/** Top line (design section 2): page title, then status text such as session and freshness. */
export function TopLine({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex h-(--topline-height) shrink-0 items-center gap-6 border-b border-line px-(--grid-pad-x)">
      <h1 className="text-title font-semibold">{title}</h1>
      {children}
    </header>
  );
}

/**
 * Footer on every page: data source on the left, disclaimer on the right
 * (ARCHITECTURE.md §10.6). It lives in the root layout, so no page can drop it.
 * The source text comes from the API's `data_source`, so it names the real provider.
 */
export function Footer() {
  return (
    <footer className="flex h-(--footer-height) shrink-0 items-center justify-between gap-4 border-t border-line px-(--grid-pad-x) text-meta text-ink-3">
      <DataSource />
      <p className="shrink-0">Paper trading. Not investment advice.</p>
    </footer>
  );
}
