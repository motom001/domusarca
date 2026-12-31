/** The lines of a table by category: a group unfolds to its categories, each of them to those below it. */
import { useState, type ReactNode } from "react";
import { Disclosure } from "@basis-app/ui";
import type { Line } from "../../shared/categories.ts";
import { useHousehold } from "./household.tsx";

export interface ShownLine {
  readonly line: Line;
  /** 0 for a group. */
  readonly depth: number;
  /** Opens and closes what lies below, and is set in by its depth. */
  readonly name: ReactNode;
}

/** Which lines are to be seen; what is open stays open while the figures change. */
export function useLines(): (lines: readonly Line[]) => ShownLine[] {
  const { t } = useHousehold();
  const [open, setOpen] = useState<readonly string[]>([]);
  const shown = (lines: readonly Line[], depth = 0): ShownLine[] =>
    lines.flatMap((line) => {
      const more = line.lines.length > 0;
      const unfolded = more && open.includes(line.key);
      const words = line.direct ? t("book.category.direct", { name: line.name }) : line.name;
      // Without an arrow the name still starts where the names beside it do.
      const inset = depth * 0.875 + (more ? 0 : 1.125);
      const name = (
        <div style={{ paddingInlineStart: `${inset}rem` }}>
          {more ? (
            <Disclosure
              shape="row"
              open={unfolded}
              onToggle={() =>
                setOpen((o) => (unfolded ? o.filter((k) => k !== line.key) : [...o, line.key]))
              }
            >
              {words}
            </Disclosure>
          ) : (
            words
          )}
        </div>
      );
      return [{ line, depth, name }, ...(unfolded ? shown(line.lines, depth + 1) : [])];
    });
  return shown;
}
