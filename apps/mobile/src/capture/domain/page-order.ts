/**
 * Gives a new list with the item at `from` moved to `to`. The other items keep their order. Gives
 * `null` when `from` or `to` is outside the list (for example a move to the left of the first page).
 */
export function moveItem<Item>(items: readonly Item[], from: number, to: number): Item[] | null {
  const inList = (index: number) => Number.isInteger(index) && index >= 0 && index < items.length;
  if (!inList(from) || !inList(to)) return null;
  const moved = [...items];
  moved.splice(to, 0, ...moved.splice(from, 1));
  return moved;
}

// The rules below also run on the UI thread, during a drag in the strip. The "worklet"
// directive lets Reanimated copy them there; in other code it is a plain string and does nothing.

/**
 * The new place of an item that the person drags along a row. `from` is its place at the start of
 * the drag, `distance` the drag distance along the row (negative to the left), `step` the width of
 * one item with its gap, and `count` the number of items in the row. The item moves one place
 * after half of a step, and stops at the first and at the last place.
 */
export function dropIndex(from: number, distance: number, step: number, count: number): number {
  "worklet";
  return Math.min(Math.max(from + Math.round(distance / step), 0), count - 1);
}

/** The place of the item at `slot` after the item at `from` moves to `to` (as `moveItem` does). */
export function slotAfterMove(slot: number, from: number, to: number): number {
  "worklet";
  if (slot === from) return to;
  if (from < slot && slot <= to) return slot - 1;
  if (to <= slot && slot < from) return slot + 1;
  return slot;
}

/** Place the layout box at the list index. Shift the tile only by the distance to its current x. */
export function tilePosition(index: number, step: number, x: number) {
  "worklet";
  const left = index * step;
  return { left, translateX: x - left };
}
