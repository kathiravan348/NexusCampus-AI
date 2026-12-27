import type { Page } from "@nexus/contracts";

/** One page of a list, for a screen that shows it a page at a time. */
export interface PageAsked {
  readonly page: number;
  readonly pageSize: number;
}

/** The page before stays on the screen until the next one is there. */
export const keepWhilePaging = ({ page }: Partial<PageAsked>) => ({
  keepPrevious: page !== undefined,
});

/** The most rows a screen loads of one list; a longer list needs a filter or a search. */
export const LIST_ROWS_MAX = 2000;
/** Pages asked for at the same time. */
const AT_ONCE = 4;

/** Every page of a list, for screens that need all rows; the API gives at most `PAGE_SIZE_MAX` at a time. */
export async function collectPages<T>(fetchPage: (page: number) => Promise<Page<T>>) {
  const first = await fetchPage(1);
  return { ...first, items: await restOf(first, fetchPage, Infinity) };
}

async function restOf<T>(
  first: Page<T>,
  fetchPage: (page: number) => Promise<Page<T>>,
  rows: number,
): Promise<T[]> {
  const items = [...first.items];
  const last = Math.ceil(Math.min(first.total, rows) / first.pageSize);
  for (let next = 2; next <= last; next += AT_ONCE) {
    const numbers = Array.from({ length: Math.min(AT_ONCE, last - next + 1) }, (_, i) => next + i);
    for (const page of await Promise.all(numbers.map(fetchPage))) items.push(...page.items);
  }
  return withoutTwins(items);
}

/** A row that moved to the next page while the pages were read must not stand in the list twice. */
function withoutTwins<T>(items: T[]): T[] {
  const seen = new Set<unknown>();
  return items.filter((item) => {
    const id = (item as { id?: unknown } | null)?.id;
    if (typeof id !== "string") return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

const isPage = (value: unknown): value is Page<unknown> => {
  const page = value as Partial<Page<unknown>> | null | undefined;
  return (
    Array.isArray(page?.items) &&
    typeof page.total === "number" &&
    typeof page.pageSize === "number"
  );
};

/** The whole list behind `read`, or its first `LIST_ROWS_MAX` rows marked as cut. Anything else passes as it is. */
export async function gatherPages<T>(
  read: (page?: number) => Promise<T>,
  everyRow = false,
): Promise<T> {
  const first = await read();
  if (!isPage(first) || first.total <= first.items.length) return first;
  const rows = everyRow ? Infinity : LIST_ROWS_MAX;
  const items = await restOf(first, (page) => read(page) as Promise<Page<unknown>>, rows);
  return { ...first, items, ...(first.total > rows ? { cutShort: true } : {}) };
}

export interface CutList {
  readonly shown: number;
  readonly total: number;
}

/** What is missing from a list that `gatherPages` had to cut, else `null`. */
export function cutList(data: unknown): CutList | null {
  if (!isPage(data) || !("cutShort" in data)) return null;
  return { shown: data.items.length, total: data.total };
}
