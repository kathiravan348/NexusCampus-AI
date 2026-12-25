import {
  FeeInvoicePostResultSchema,
  FeeInvoiceRunSchema,
  FeeInvoiceSchema,
  FeeReceiptSchema,
  FeeRefundSchema,
  type FeeInvoicePostInput,
  type FeeInvoiceRunInput,
  type FeeReceipt,
  type FeeRefundDecisionInput,
  type FeeRefundInput,
} from "@nexus/contracts";
import { useMutation } from "@tanstack/react-query";
import { useServices } from "../query";
import { useFeeWrite } from "./m18";

/* Invoices, refunds and receipts (NEX-807): online only. */

export function usePreviewFeeInvoices() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (body: FeeInvoiceRunInput) =>
      client.send("POST", "/fee-invoices/preview", body, FeeInvoiceRunSchema),
    gcTime: 0,
  });
}

export function usePostFeeInvoices() {
  return useFeeWrite(
    (body: FeeInvoicePostInput) => ({ method: "POST", path: "/fee-invoices", body }),
    FeeInvoicePostResultSchema,
  );
}

export function useVoidFeeInvoice() {
  return useFeeWrite(
    (id: string) => ({
      method: "POST",
      path: `/fee-invoices/${encodeURIComponent(id)}/void`,
      body: {},
    }),
    FeeInvoiceSchema,
  );
}

export function useRequestFeeRefund() {
  return useFeeWrite(
    (body: FeeRefundInput) => ({ method: "POST", path: "/fee-refunds", body }),
    FeeRefundSchema,
  );
}

export function useDecideFeeRefund() {
  return useFeeWrite(
    ({ id, input }: { id: string; input: FeeRefundDecisionInput }) => ({
      method: "POST",
      path: `/fee-refunds/${encodeURIComponent(id)}/decide`,
      body: input,
    }),
    FeeRefundSchema,
  );
}

/** Reads a receipt to print it once. A mutation, so it is never kept in the offline cache. */
export function useFeeReceipt() {
  const { client } = useServices();
  return useMutation<FeeReceipt, Error, string>({
    mutationFn: (paymentId) =>
      client.get(`/fee-payments/${encodeURIComponent(paymentId)}/receipt`, FeeReceiptSchema),
    gcTime: 0,
  });
}
