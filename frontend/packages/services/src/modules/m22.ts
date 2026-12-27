import {
  PAGE_SIZE_MAX,
  ReportCardCheckSchema,
  ReportCardPrintSchema,
  ReportCardSchema,
  ReportCardsMadeSchema,
  pageSchema,
  type ReportCardPrintInput,
  type ReportCardRemarksInput,
  type ReportCardStatusInput,
  type ReportCardsInput,
  type ReportCardsMakeInput,
  type ReportCardsStatusInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const ReportCardPage = pageSchema(ReportCardSchema);

export interface ReportCardFilter {
  readonly learnerId?: string;
  readonly classGroupId?: string;
  /** Only this card, when the viewer may see it. */
  readonly cardId?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

/** Report cards, the newest first; all of them unless a page is named. */
export function useReportCards(filter: ReportCardFilter = {}, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m22.reportCards(s, filter),
    (c, signal) => c.get("/report-cards", ReportCardPage, { ...all, ...filter }, { signal }),
    enabled,
    undefined,
    { keepPrevious: filter.cardId === undefined },
  );
}

export function useUpdateReportCardStatus() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: ({ id, status }: ReportCardStatusInput & { id: string }) => {
      if (!navigator.onLine) throw new Error("offline");
      return client.send(
        "POST",
        `/report-cards/${encodeURIComponent(id)}/status`,
        { status },
        ReportCardSchema,
      );
    },
    onSettled: async () => {
      if (!session) return;
      await qc.invalidateQueries({
        queryKey: queryKeys.m22.reportCards(session, {}).slice(0, -1),
      });
    },
  });
}

/** After a write every list of report cards is read again. */
function useCardsAgain() {
  const { session } = useSession();
  const qc = useQueryClient();
  return async () => {
    if (!session) return;
    await qc.invalidateQueries({
      queryKey: queryKeys.m22.reportCards(session, {}).slice(0, -1),
    });
  };
}

/** What making the cards of a class would do (NEX-813); asked again each time, never cached. */
export function useCheckReportCards() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: ReportCardsInput) =>
      client.send("POST", "/report-cards/check", input, ReportCardCheckSchema),
    gcTime: 0,
  });
}

export function useMakeReportCards() {
  const { client } = useServices();
  const onSuccess = useCardsAgain();
  return useMutation({
    mutationFn: (input: ReportCardsMakeInput) =>
      client.send("POST", "/report-cards/make", input, ReportCardsMadeSchema),
    onSuccess,
  });
}

/** Moves the cards of a class together: all or none. */
export function useMoveReportCards() {
  const { client } = useServices();
  const onSuccess = useCardsAgain();
  return useMutation({
    mutationFn: (input: ReportCardsStatusInput) =>
      client.send("POST", "/report-cards/status", input, ReportCardsMadeSchema),
    onSuccess,
  });
}

export function useSaveReportCardRemarks() {
  const { client } = useServices();
  const onSuccess = useCardsAgain();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ReportCardRemarksInput }) =>
      client.send(
        "PUT",
        `/report-cards/${encodeURIComponent(id)}/remarks`,
        input,
        ReportCardSchema,
      ),
    onSuccess,
  });
}

/** Fresh, authorised and audited each time; never cached on the device. */
export function useReportCardPrint() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: ReportCardPrintInput) =>
      client.send("POST", "/report-card-prints", input, ReportCardPrintSchema),
    gcTime: 0,
  });
}
