/**
 * Order of companies and contacts on the Research, Drafts and Campaign
 * pages. Default: the order of your imported CSV (lists in import order,
 * then row order; a company sits where its first contact is). Optional:
 * company name, or status (what needs you first). Sorting is stable, so
 * ties keep CSV order.
 */
export type ListOrder = "csv" | "name" | "status";

export const LIST_ORDER_LABELS: Record<ListOrder, string> = {
  csv: "CSV order",
  name: "Company name",
  status: "Status",
};

/** "listId:contactId" → position across all lists (list order, then row order). */
export function contactPositions(contacts: readonly { list: { id: string }; contact: { id: string } }[]): Map<string, number> {
  return new Map(contacts.map((x, i) => [`${x.list.id}:${x.contact.id}`, i]));
}

export function orderItems<T>(
  items: readonly T[],
  order: ListOrder,
  keys: { name: (t: T) => string; status: (t: T) => number; position?: (t: T) => number },
): T[] {
  const pos = new Map(items.map((t) => [t, keys.position?.(t) ?? Number.MAX_SAFE_INTEGER]));
  const index = new Map(items.map((t, i) => [t, i]));
  const csv = (a: T, b: T) => pos.get(a)! - pos.get(b)! || index.get(a)! - index.get(b)!;
  const by: Record<ListOrder, (a: T, b: T) => number> = {
    csv,
    name: (a, b) => keys.name(a).localeCompare(keys.name(b), undefined, { sensitivity: "base" }) || csv(a, b),
    status: (a, b) => keys.status(a) - keys.status(b) || csv(a, b),
  };
  return [...items].sort(by[order]);
}
