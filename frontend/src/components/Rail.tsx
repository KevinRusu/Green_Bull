"use client"; // usePathname() reads the current route in the browser.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type RailItem = {
  label: string;
  icon: ReactNode;
  /** Route of a page that exists. Items without one are shown but disabled. */
  href?: string;
  /** Why an item is disabled, shown as a tooltip and read by screen readers. */
  later?: string;
};

const MAIN_ITEMS: RailItem[] = [
  { label: "Dashboard", href: "/", icon: <DashboardIcon /> },
  {
    label: "Forecasting",
    icon: <ForecastingIcon />,
    later: "Coming in phase 3",
  },
  { label: "Trading", icon: <TradingIcon />, later: "Coming in phase 4" },
];

const SETTINGS: RailItem = {
  label: "Settings",
  icon: <SettingsIcon />,
  later: "Coming later",
};

/** Left rail (design section 2): logo, tabs, spacer, settings. Icon plus label on every item. */
export function Rail() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 flex h-dvh w-(--rail-width) shrink-0 flex-col border-r border-line"
    >
      <div className="flex h-(--topline-height) shrink-0 items-center justify-center text-brand">
        <BullLogo />
        <span className="sr-only">Green Bull</span>
      </div>
      <ul className="flex flex-1 flex-col pt-3">
        {MAIN_ITEMS.map((item) => (
          <li key={item.label}>
            <RailEntry item={item} active={item.href === pathname} />
          </li>
        ))}
        <li className="mt-auto pb-3">
          <RailEntry item={SETTINGS} active={false} />
        </li>
      </ul>
    </nav>
  );
}

function RailEntry({ item, active }: { item: RailItem; active: boolean }) {
  const layout =
    "relative flex flex-col items-center gap-1 py-2.5 text-meta leading-none";

  if (!item.href) {
    return (
      <span
        aria-disabled="true"
        title={item.later}
        className={`${layout} cursor-default text-ink-3`}
      >
        {item.icon}
        {item.label}
        <span className="sr-only">({item.later})</span>
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`${layout} outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-ink-2 ${
        active
          ? "bg-panel font-medium text-ink before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-ink"
          : "text-ink-2 hover:bg-panel-2 hover:text-ink"
      }`}
    >
      {item.icon}
      {item.label}
    </Link>
  );
}

/* Icons: inline SVG, 24-unit grid, drawn with the current text colour. */

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function DashboardIcon() {
  return (
    <Icon>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </Icon>
  );
}

function ForecastingIcon() {
  return (
    <Icon>
      <path d="M3 17l5-5 4 3 9-9" />
      <path d="M16 6h5v5" />
    </Icon>
  );
}

function TradingIcon() {
  return (
    <Icon>
      <path d="M3 3v18h18" />
      <path d="M8 17v-5M13 17V8M18 17v-3" />
    </Icon>
  );
}

function SettingsIcon() {
  return (
    <Icon>
      <path d="M10 4.7 10.6 2.1h2.8l.6 2.6 1.8.7 2.2-1.4 2 2-1.4 2.2.7 1.8 2.6.6v2.8l-2.6.6-.7 1.8 1.4 2.2-2 2-2.2-1.4-1.8.7-.6 2.6h-2.8l-.6-2.6-1.8-.7-2.2 1.4-2-2 1.4-2.2-.7-1.8-2.6-.6v-2.8l2.6-.6.7-1.8L4 6l2-2 2.2 1.4Z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

/** Bull head: the only place the brand green appears. */
function BullLogo() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={26}
      height={26}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 4.5c.5 3 2.5 5 5.5 5M21.5 4.5c-.5 3-2.5 5-5.5 5" />
      <path d="M7 9.5h10l-1.3 7.2a3.7 3.7 0 0 1-7.4 0Z" />
      <path d="M10 13h.01M14 13h.01" strokeWidth={2.5} />
    </svg>
  );
}
