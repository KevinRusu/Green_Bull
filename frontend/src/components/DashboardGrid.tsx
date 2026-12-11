import type { CSSProperties } from "react";
import { DASHBOARD_LAYOUT, PANELS } from "@/lib/dashboard";
import { placePanel } from "@/lib/grid";
import { Panel, PanelEmpty } from "./Panel";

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
            className="row-span-(--panel-rows) wide:col-(--panel-column) wide:row-(--panel-row)"
          >
            <PanelEmpty placeholder={placeholder} roadmapStep={roadmapStep} />
          </Panel>
        );
      })}
    </div>
  );
}
