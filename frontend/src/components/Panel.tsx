import type { CSSProperties, ReactNode } from "react";

type PanelProps = {
  id: string;
  title: string;
  className?: string;
  style?: CSSProperties;
  /**
   * Hide the heading visually (it stays for screen readers, so the region keeps
   * its name) and drop the inner padding: for panels whose content speaks for
   * itself, like the index strip.
   */
  titleHidden?: boolean;
  children: ReactNode;
};

/**
 * A titled dashboard panel. It never knows where it sits: it fills the box the
 * grid gives it, scrolls inside itself when its content overflows, and is a
 * container-query container (`@container`), so its contents can adapt to the
 * panel's width rather than the window's.
 */
export function Panel({
  id,
  title,
  className = "",
  style,
  titleHidden = false,
  children,
}: PanelProps) {
  const headingId = `panel-${id}-title`;
  return (
    <section
      aria-labelledby={headingId}
      style={style}
      className={`@container flex min-h-0 flex-col overflow-hidden rounded-panel bg-panel ${className}`}
    >
      <h2
        id={headingId}
        className={
          titleHidden ? "sr-only" : "shrink-0 px-3 pt-2.5 pb-1 font-semibold"
        }
      >
        {title}
      </h2>
      <div
        className={`min-h-0 flex-1 overflow-auto ${titleHidden ? "py-2" : "px-3 pb-2.5"}`}
      >
        {children}
      </div>
    </section>
  );
}

/** Empty state: what the panel will show and which roadmap step fills it. */
export function PanelEmpty({
  placeholder,
  roadmapStep,
}: {
  placeholder: string;
  roadmapStep: string | null;
}) {
  return (
    <div className="flex h-full flex-col justify-center gap-0.5">
      <p className="text-cell text-ink-2">{placeholder}</p>
      <p className="text-meta text-ink-3">
        {roadmapStep === null
          ? "No roadmap step yet."
          : `Arrives in step ${roadmapStep}.`}
      </p>
    </div>
  );
}
