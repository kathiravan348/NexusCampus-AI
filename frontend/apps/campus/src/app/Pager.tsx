import type { Page } from "@nexus/contracts";
import { DataTablePagination } from "@nexus/ui-core";
import { useState } from "react";

const SIZES = [25, 50, 100];

export interface PageState {
  readonly page: number;
  readonly pageSize: number;
  readonly setPage: (page: number) => void;
  readonly setPageSize: (size: number) => void;
}

/**
 * Which page of a long list is shown. Go back to page 1 when a filter changes, or name what is filtered in `of`:
 * another text starts at page 1 again.
 */
export function usePageState(of = ""): PageState {
  const [at, setAt] = useState({ of, page: 1 });
  const page = at.of === of ? at.page : 1;
  const setPage = (next: number) => setAt({ of, page: next });
  const [pageSize, setSize] = useState(SIZES[0]!);
  return {
    page,
    pageSize,
    setPage,
    setPageSize: (size) => {
      setSize(size);
      setPage(1);
    },
  };
}

/** What a list is asked for: the page without the ways to change it. */
export const pageOf = ({ page, pageSize }: PageState) => ({ page, pageSize });

/** The rows of the shown page, for a list that is loaded whole. */
export const onPage = <T,>(rows: readonly T[], { page, pageSize }: PageState): readonly T[] =>
  rows.slice((page - 1) * pageSize, page * pageSize);

/** The page buttons below a list of cards; nothing while everything fits on one page. */
export function Pager({
  state,
  data,
  loading,
}: {
  readonly state: PageState;
  readonly data: Pick<Page<unknown>, "total"> | undefined;
  readonly loading: boolean;
}) {
  const total = data?.total ?? 0;
  if (total <= SIZES[0]! && state.page === 1) return null;
  return (
    <DataTablePagination
      page={state.page}
      pageSize={state.pageSize}
      total={total}
      pageSizes={SIZES}
      loading={loading}
      onPageChange={state.setPage}
      onPageSizeChange={state.setPageSize}
    />
  );
}
