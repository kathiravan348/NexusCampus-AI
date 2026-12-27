import {
  ConcessionSchema,
  FeeHeadSchema,
  FeeInvoiceSchema,
  FeePaymentSchema,
  FeePlanSchema,
  FeeRefundSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type ConcessionEndInput,
  type ConcessionInput,
  type FeeHeadInput,
  type FeeInvoiceStatus,
  type FeePayment,
  type FeePaymentInput,
  type FeePlanInput,
} from "@nexus/contracts";
import { listOutbox, subscribeOutbox, type OutboxEntry } from "@nexus/offline";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";
import type { Parser } from "../client";

const all = { pageSize: PAGE_SIZE_MAX };
const FeeHeadPage = pageSchema(FeeHeadSchema);
const FeePlanPage = pageSchema(FeePlanSchema);
const ConcessionPage = pageSchema(ConcessionSchema);
const FeeInvoicePage = pageSchema(FeeInvoiceSchema);
const FeePaymentPage = pageSchema(FeePaymentSchema);
const FeeRefundPage = pageSchema(FeeRefundSchema);

export function useFeeHeads() {
  return useScopedQuery(queryKeys.m18.feeHeads, (c, signal) =>
    c.get("/fee-heads", FeeHeadPage, all, { signal }),
  );
}

export function useFeePlans() {
  return useScopedQuery(queryKeys.m18.feePlans, (c, signal) =>
    c.get("/fee-plans", FeePlanPage, all, { signal }),
  );
}

/** Concessions, the newest first; all of them unless a page is named. */
export function useConcessions(page?: { readonly page: number; readonly pageSize: number }) {
  return useScopedQuery(
    (s) => queryKeys.m18.concessions(s, page?.page, page?.pageSize),
    (c, signal) => c.get("/concessions", ConcessionPage, { ...all, ...page }, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
  );
}

/** `due`: `open` for all invoices that wait for money, `overdue` for those past their day. */
export interface FeeInvoiceFilter {
  readonly page?: number;
  readonly pageSize?: number;
  readonly learnerId?: string;
  readonly status?: FeeInvoiceStatus;
  readonly due?: "open" | "overdue";
}

export interface FeePaymentFilter {
  readonly invoiceId?: string;
  readonly page?: number;
  readonly pageSize?: number;
  /** Only payments that someone wants back. */
  readonly refunds?: true;
}

/** Fee invoices, the newest first; all of them unless a page is named. */
export function useFeeInvoices(filter: FeeInvoiceFilter = {}, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m18.feeInvoices(s, filter),
    (c, signal) => c.get("/fee-invoices", FeeInvoicePage, { ...all, ...filter }, { signal }),
    enabled,
    undefined,
    { keepPrevious: filter.page !== undefined },
  );
}

/** Fee payments, the newest first; all of them unless a page is named. */
export function useFeePayments(filter: FeePaymentFilter = {}) {
  return useScopedQuery(
    (s) => queryKeys.m18.feePayments(s, filter),
    (c, signal) => c.get("/fee-payments", FeePaymentPage, { ...all, ...filter }, { signal }),
    true,
    undefined,
    { keepPrevious: filter.page !== undefined },
  );
}

export function useFeeRefunds() {
  return useScopedQuery(queryKeys.m18.feeRefunds, (c, signal) =>
    c.get("/fee-refunds", FeeRefundPage, all, { signal }),
  );
}

/** An online fee write; every M18 list reads again after it. */
export function useFeeWrite<Input, Output>(
  request: (input: Input) => { method: "POST" | "PUT"; path: string; body: unknown },
  schema: Parser<Output>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation<Output, Error, Input>({
    mutationFn: (input) => {
      const { method, path, body } = request(input);
      return client.send(method, path, body, schema);
    },
    onSuccess: async () => {
      if (!scope) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m18.feeHeads(scope).slice(0, -1) });
    },
  });
}

/** `id` null adds; else the row with that id is replaced. */
const saveAt = <T>(leaf: string, { id, input }: { id: string | null; input: T }) =>
  id === null
    ? ({ method: "POST", path: leaf, body: input } as const)
    : ({ method: "PUT", path: `${leaf}/${encodeURIComponent(id)}`, body: input } as const);

export function useSaveFeeHead() {
  return useFeeWrite(
    (save: { id: string | null; input: FeeHeadInput }) => saveAt("/fee-heads", save),
    FeeHeadSchema,
  );
}

export function useSaveFeePlan() {
  return useFeeWrite(
    (save: { id: string | null; input: FeePlanInput }) => saveAt("/fee-plans", save),
    FeePlanSchema,
  );
}

export function useGiveConcession() {
  return useFeeWrite(
    (body: ConcessionInput) => ({ method: "POST", path: "/concessions", body }),
    ConcessionSchema,
  );
}

export function useEndConcession() {
  return useFeeWrite(
    ({ id, input }: { id: string; input: ConcessionEndInput }) => ({
      method: "POST",
      path: `/concessions/${encodeURIComponent(id)}/end`,
      body: input,
    }),
    ConcessionSchema,
  );
}

export type RecordFeePaymentVars = Omit<FeePaymentInput, "deviceId"> & {
  readonly deviceId?: string | null;
};

export interface PendingFeePayment {
  readonly entryId: string;
  readonly status: OutboxEntry["status"];
  readonly deviceId: string;
  readonly input: FeePaymentInput;
}

const FEE_PAYMENT_OP = "fees.payment";

/** Records a manual fee receipt (M18, L2 offline outbox) and invalidates M18 queries on sync. */
export function useRecordFeePayment() {
  const { db, scope } = useServices();
  const qc = useQueryClient();
  const [pendingPayments, setPendingPayments] = useState<readonly PendingFeePayment[]>([]);
  const [replayFailed, setReplayFailed] = useState(false);

  useEffect(() => {
    if (!scope) {
      setPendingPayments([]);
      setReplayFailed(false);
      return;
    }
    let active = true;
    const load = () => {
      void listOutbox(db, scope)
        .then((entries) => {
          if (!active) return;
          const mine = entries.filter(
            (entry) => entry.moduleId === "M18" && entry.operation === FEE_PAYMENT_OP,
          );
          setPendingPayments(
            mine
              .filter((entry) => entry.status === "pending" || entry.status === "syncing")
              .map((entry) => ({
                entryId: entry.id,
                status: entry.status,
                deviceId: entry.deviceId,
                input: { ...(entry.payload as RecordFeePaymentVars), deviceId: entry.deviceId },
              })),
          );
          setReplayFailed(mine.some((entry) => entry.status === "failed"));
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeOutbox(db, scope, load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db, scope]);

  const mutation = useOutboxMutation<RecordFeePaymentVars, FeePayment>({
    moduleId: "M18",
    operation: FEE_PAYMENT_OP,
    mergeRule: "append-only",
    priority: "high",
    send: async (client, input, idempotencyKey) => {
      const queued = scope
        ? (await listOutbox(db, scope)).find((entry) => entry.idempotencyKey === idempotencyKey)
        : undefined;
      const body: FeePaymentInput = {
        invoiceIds: input.invoiceIds,
        currency: input.currency,
        amount: input.amount,
        method: input.method,
        receivedAt: input.receivedAt,
        deviceId: queued ? queued.deviceId : null,
      };
      const payment = await client.send("POST", "/fee-payments", body, FeePaymentSchema, {
        headers: idempotencyHeaders(idempotencyKey),
      });
      if (scope) {
        await qc.invalidateQueries({ queryKey: queryKeys.m18.feeHeads(scope).slice(0, -1) });
      }
      return payment;
    },
  });

  return { ...mutation, pendingPayments, replayFailed };
}
