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
