// Items that were deleted from the Items sheet.
//
// Other sheets (purchases, stock loss, bill lines…) can still point at an item id whose row is gone. Those
// rows are hidden from item lists, counts and stock totals — read-side only: nothing is ever written back
// to the sheet, and recorded money (bill totals, supplier balances, payments, expenses) is not touched.

/** The ids of every item row that exists (active or archived). */
export function knownItemIds(items = []) {
  return new Set((items || []).map((i) => i.id));
}

/** True when `itemId` has no row in Items any more (the item was deleted). */
export function isDeletedItem(itemId, items = []) {
  return !(items || []).some((i) => i.id === itemId);
}

/** Keeps only the rows whose `itemId` still exists in Items. */
export function withoutDeletedItems(rows = [], items = []) {
  const known = knownItemIds(items);
  return (rows || []).filter((r) => known.has(r.itemId));
}

/** Name for an item id, safe when the row is missing. */
export function itemLabel(itemId, items = []) {
  return (items || []).find((i) => i.id === itemId)?.name || 'Deleted item';
}
