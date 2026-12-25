import type { Page } from "@nexus/contracts";

/** Every page of a list, for screens that need all rows; the API gives at most `PAGE_SIZE_MAX` at a time. */
export async function collectPages<T>(fetchPage: (page: number) => Promise<Page<T>>) {
  const first = await fetchPage(1);
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
    items.push(...(await fetchPage(page)).items);
  }
  return { ...first, items };
}
