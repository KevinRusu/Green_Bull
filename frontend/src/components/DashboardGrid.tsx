import type { ComponentType, CSSProperties } from "react";
import { DASHBOARD_LAYOUT, PANELS, type PanelId } from "@/lib/dashboard";
import { placePanel } from "@/lib/grid";
import { IndicesPanel } from "./IndicesPanel";
import { Panel, PanelEmpty } from "./Panel";
import { SectorsPanel } from "./SectorsPanel";

/** Panels that have content so far; the others show their empty state. */
const PANEL_CONTENT: Partial<
  Record<PanelId, { Content: ComponentType; titleHidden: boolean }>
> = {
  indices: { Content: IndicesPanel, titleHidden: true },
  sectors: { Content: SectorsPanel, titleHidden: false },
};

/**
 * Renders DASHBOARD_LAYOUT on a CSS grid.
 *
 * Narrow (below 1200 px): one column, panels in array order, each `h` rows tall.
 * Wide (`wide:`): 12 columns, each panel at the position placePanel() computes.
 *
 * The placement goes in as CSS variables, not as inline `grid-column`/`grid-row`:
 * an inline style would beat the classes, so the narrow layout could not ignore it.
 */
export function DashboardGrid() {
  return (
    <div className="grid auto-rows-(--grid-row-height) grid-cols-1 gap-(--grid-gap) wide:grid-cols-12">
      {DASHBOARD_LAYOUT.map((item) => {
        const { gridColumn, gridRow } = placePanel(item);
        const { title, placeholder, roadmapStep } = PANELS[item.i];
        const content = PANEL_CONTENT[item.i];
        const placement = {
          "--panel-column": gridColumn,
          "--panel-row": gridRow,
          "--panel-rows": item.h,
        } as CSSProperties;
        return (
          <Panel
            key={item.i}
            id={item.i}
            title={title}
            style={placement}
            titleHidden={content?.titleHidden}
            className="row-span-(--panel-rows) wide:col-(--panel-column) wide:row-(--panel-row)"
          >
            {content ? (
              <content.Content />
            ) : (
              <PanelEmpty placeholder={placeholder} roadmapStep={roadmapStep} />
            )}
          </Panel>
        );
      })}
    </div>
  );
}
