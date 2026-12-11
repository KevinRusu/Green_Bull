/**
 * Grid placement for dashboard panels.
 *
 * A layout item uses react-grid-layout's shape ({ i, x, y, w, h }, 0-based, in grid
 * cells), so drag-and-drop can later swap the renderer without changing the data.
 * Today a plain CSS grid renders it (docs/design/dashboard-layout.md, section 3).
 */

export const GRID_COLUMNS = 12;

export type LayoutItem<Id extends string = string> = {
  i: Id;
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Values for the CSS `grid-column` and `grid-row` properties. */
export type GridPlacement = {
  gridColumn: string;
  gridRow: string;
};

/**
 * Turns a layout item into CSS grid placement: 0-based x/y become 1-based grid
 * lines, and w/h become spans. `{ x: 8, y: 2, w: 4, h: 2 }` → column `9 / span 4`,
 * row `3 / span 2`.
 *
 * Throws a RangeError for an item that cannot sit on the grid. CSS would silently
 * ignore an invalid placement and drop the panel somewhere else.
 */
export function placePanel(item: LayoutItem): GridPlacement {
  const { i, x, y, w, h } = item;
  const problem = placementProblem(item);
  if (problem) {
    throw new RangeError(
      `Layout item "${i}" (x ${x}, y ${y}, w ${w}, h ${h}): ${problem}.`,
    );
  }
  return {
    gridColumn: `${x + 1} / span ${w}`,
    gridRow: `${y + 1} / span ${h}`,
  };
}

function placementProblem({ x, y, w, h }: LayoutItem): string | null {
  if (![x, y, w, h].every(Number.isInteger)) {
    return "x, y, w and h must be whole numbers";
  }
  if (x < 0 || y < 0) return "x and y must be 0 or more";
  if (w < 1 || h < 1) return "w and h must be 1 or more";
  if (x + w > GRID_COLUMNS) {
    return `x + w must not exceed ${GRID_COLUMNS} columns`;
  }
  return null;
}
