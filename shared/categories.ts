/** Categories stand in a group or in another category; these walk through that tree. */

export interface Branch {
  readonly id: string;
  readonly name: string;
  readonly group_id: string;
  readonly parent_id: string | null;
}

/** So many levels a category may lie below its group. */
export const MOST_LEVELS = 5;

export interface Placed<C> {
  readonly category: C;
  /** 0 stands in the group itself. */
  readonly depth: number;
}

/** The categories in their order, each followed by those below it. */
export function inOrder<C extends Branch>(categories: readonly C[]): Placed<C>[] {
  const below = new Map<string | null, C[]>();
  for (const c of categories) {
    const list = below.get(c.parent_id);
    if (list) list.push(c);
    else below.set(c.parent_id, [c]);
  }
  const walk = (parent: string | null, depth: number): Placed<C>[] =>
    (below.get(parent) ?? []).flatMap((category) => [
      { category, depth },
      ...walk(category.id, depth + 1),
    ]);
  return walk(null, 0);
}

/** A category and everything below it. */
export function withBelow(categories: readonly Branch[], id: string): Set<string> {
  const found = new Set([id]);
  for (const { category: c } of inOrder(categories))
    if (c.parent_id !== null && found.has(c.parent_id)) found.add(c.id);
  return found;
}

/** The names from the top down to a category, without its group: "Car › Petrol". */
export function pathOf(
  category: (id: string) => Branch | undefined,
  id: string,
  between = " › ",
): string {
  const names: string[] = [];
  for (let c = category(id); c; c = c.parent_id === null ? undefined : category(c.parent_id))
    names.unshift(c.name);
  return names.join(between);
}

/** One line of a table by category: a group, a category with what lies below it, or only the category itself. */
export interface Line {
  readonly key: string;
  readonly name: string;
  /** The category stands here without those below it, beside them. */
  readonly direct: boolean;
  /** Which bookings it counts, in the words of the API. */
  readonly filter: { readonly group?: string; readonly category?: string; readonly direct?: "yes" };
  /** The categories whose figures add up to it. */
  readonly ids: readonly string[];
  readonly lines: readonly Line[];
}

/** The groups as lines with their categories below; only what `has` something in it. */
export function linesOf(
  groups: readonly { readonly id: string; readonly name: string }[],
  categories: readonly Branch[],
  has: (category: string) => boolean,
): Line[] {
  const below = (group: string, parent: string | null): Line[] =>
    categories
      .filter((c) => c.group_id === group && c.parent_id === parent)
      .flatMap((c) => {
        const inner = below(group, c.id);
        const own = has(c.id);
        if (!own && inner.length === 0) return [];
        const itself = { key: c.id, name: c.name, direct: false, ids: [c.id], lines: [] };
        if (inner.length === 0) return [{ ...itself, filter: { category: c.id } }];
        const direct: Line = {
          ...{ ...itself, key: `${c.id}+`, direct: true },
          filter: { category: c.id, direct: "yes" },
        };
        const lines = own ? [...inner, direct] : inner;
        return [{ ...itself, filter: { category: c.id }, ids: lines.flatMap((l) => l.ids), lines }];
      });
  return groups.flatMap((g) => {
    const lines = below(g.id, null);
    return lines.length === 0
      ? []
      : [
          {
            ...{ key: g.id, name: g.name, direct: false, filter: { group: g.id } },
            ids: lines.flatMap((l) => l.ids),
            lines,
          },
        ];
  });
}
