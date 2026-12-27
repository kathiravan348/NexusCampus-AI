import type { FeePaymentInput } from "@nexus/contracts";
import { isKnownMessageKey, type MessageKey, type Translate } from "@nexus/i18n";
import type { UseFormSetError } from "react-hook-form";

const SERVER_FIELD_KEYS: Readonly<Record<string, readonly [keyof FeePaymentInput, MessageKey]>> = {
  invoiceIds: ["invoiceIds", "m18.recordDialog.invalidInvoices"],
  currency: ["invoiceIds", "m18.recordDialog.currencyMismatch"],
  amount: ["amount", "m18.recordDialog.amountExceedsBalance"],
  method: ["method", "m18.recordDialog.invalidMethod"],
  receivedAt: ["receivedAt", "m18.recordDialog.invalidDate"],
};

export function errText(
  err: { readonly message?: unknown } | undefined,
  fallback: MessageKey,
  t: Translate,
): string | undefined {
  if (!err) return undefined;
  return typeof err.message === "string" && isKnownMessageKey(err.message)
    ? t(err.message)
    : t(fallback);
}

export function applyServerDetails(
  details: readonly { readonly path: string }[] | undefined,
  setError: UseFormSetError<FeePaymentInput>,
): void {
  let matched = false;
  for (const detail of details ?? []) {
    const mapped = SERVER_FIELD_KEYS[detail.path];
    if (!mapped) continue;
    setError(mapped[0], { type: "server", message: mapped[1] });
    matched = true;
  }
  if (!matched) setError("root", { type: "server", message: "m18.recordDialog.invalidRequest" });
}
