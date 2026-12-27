import { zodResolver } from "@hookform/resolvers/zod";
import { FeePaymentInputSchema, type FeeInvoice, type FeePaymentInput } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useFeeInvoices,
  useNamesOfLearners,
  type useRecordFeePayment,
} from "@nexus/services";
import { Button, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { PLAIN_LIST_MAX } from "../../app/PersonField";
import { useRuntime } from "../../app/TenantRuntime";
import { applyServerDetails, errText } from "./paymentErrors";
import { PaymentInvoices } from "./PaymentInvoices";
import { PaymentLearnerField } from "./PaymentLearnerField";
import {
  defaultReceivedAtLocal,
  groupOpenInvoices,
  majorToMinor,
  makePaymentDefaults,
  PAYMENT_METHOD_KEY,
  toUtcIso,
} from "./PaymentsTab";

export { majorToMinor };
const isOpen = (i: FeeInvoice) =>
  (i.status === "issued" || i.status === "part_paid") && i.total > i.paid;
const MANUAL_METHODS: readonly FeePaymentInput["method"][] = ["cash", "cheque", "bank_transfer"];

export interface RecordPaymentDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly online: boolean;
  readonly invoices: readonly FeeInvoice[];
  /** `invoices` is not the whole list of open invoices. */
  readonly cut?: boolean;
  readonly recordPayment: ReturnType<typeof useRecordFeePayment>;
}

/** Modal form for recording a manual cash / cheque / bank-transfer receipt (M18, L2 offline). */
export function RecordPaymentDialog(props: RecordPaymentDialogProps) {
  const { open, onOpenChange, online, invoices, cut = false, recordPayment } = props;
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const [selectedLearnerId, setSelectedLearnerId] = useState("");
  // Too many open invoices to have them all here: ask for those of the chosen learner.
  const lookUp = cut && online;
  const own = useFeeInvoices(
    { learnerId: selectedLearnerId, due: "open" },
    open && lookUp && selectedLearnerId !== "",
  );
  const known = lookUp ? own.data?.items : invoices;
  const openInvoices = useMemo(() => (known ?? []).filter(isOpen), [known]);
  const { names: learnerLabels } = useNamesOfLearners(openInvoices.map((row) => row.learnerId));
  const learnerGroups = useMemo(
    () => groupOpenInvoices(openInvoices, learnerLabels),
    [learnerLabels, openInvoices],
  );
  const many = lookUp || learnerGroups.length > PLAIN_LIST_MAX;
  const [amountText, setAmountText] = useState("");
  const [receivedAtLocal, setReceivedAtLocal] = useState(() => defaultReceivedAtLocal());
  const form = useForm<FeePaymentInput>({
    resolver: zodResolver(FeePaymentInputSchema),
    defaultValues: makePaymentDefaults(undefined, new Date().toISOString()),
  });
  const { register, handleSubmit, reset, watch, setValue, setError } = form;
  const { errors } = form.formState;
  const wasOpen = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (!opening) return;
    const nowLocal = defaultReceivedAtLocal();
    // Among many nobody is chosen, so that no money is written down for a stranger.
    const firstGroup = many ? undefined : learnerGroups[0];
    setSelectedLearnerId(firstGroup?.learnerId ?? "");
    setAmountText("");
    setReceivedAtLocal(nowLocal);
    const iso = toUtcIso(nowLocal) ?? new Date().toISOString();
    reset(makePaymentDefaults(firstGroup?.invoices[0], iso));
  }, [open, learnerGroups, many, reset]);

  const firstOwn = lookUp ? learnerGroups[0]?.invoices[0] : undefined;
  const typedAmount = useRef("");
  typedAmount.current = amountText;
  useEffect(() => {
    if (!firstOwn) return;
    setValue("invoiceIds", [firstOwn.id], { shouldValidate: true });
    setValue("currency", firstOwn.currency);
    setValue("amount", majorToMinor(typedAmount.current, firstOwn.currency));
  }, [firstOwn, setValue]);

  const activeGroup =
    learnerGroups.find((group) => group.learnerId === selectedLearnerId) ??
    (many ? undefined : learnerGroups[0]);
  const learnerInvoices = activeGroup?.invoices ?? [];
  const selectedIds = watch("invoiceIds");
  const selectedInvoices = learnerInvoices.filter((inv) => selectedIds.includes(inv.id));
  const activeCurrency =
    selectedInvoices[0]?.currency ??
    learnerInvoices[0]?.currency ??
    openInvoices[0]?.currency ??
    "GBP";
  const selectedBalance = selectedInvoices.reduce((sum, inv) => sum + (inv.total - inv.paid), 0);
  const methodOptions = MANUAL_METHODS.map((m) => ({ value: m, label: t(PAYMENT_METHOD_KEY[m]) }));

  const syncAmount = (currency: string, raw = amountText) => {
    setValue("currency", currency);
    setValue("amount", majorToMinor(raw, currency), {
      shouldValidate: errors.amount !== undefined,
    });
  };
  const onLearnerChange = (nextLearnerId: string) => {
    setSelectedLearnerId(nextLearnerId);
    const firstInv = learnerGroups.find((row) => row.learnerId === nextLearnerId)?.invoices[0];
    setValue("invoiceIds", firstInv ? [firstInv.id] : [], { shouldValidate: !lookUp });
    syncAmount(firstInv?.currency ?? activeCurrency);
  };
  const toggleInvoice = (invoiceId: string, checked: boolean) => {
    const next = checked
      ? [...new Set([...selectedIds, invoiceId])]
      : selectedIds.filter((id) => id !== invoiceId);
    setValue("invoiceIds", next, { shouldValidate: true });
    const nextFirst = learnerInvoices.find((inv) => next.includes(inv.id));
    if (nextFirst) syncAmount(nextFirst.currency);
  };

  const onSubmit = handleSubmit(async (data) => {
    if (new Set(selectedInvoices.map((inv) => inv.currency)).size > 1) {
      setError("invoiceIds", { type: "validate", message: "m18.recordDialog.currencyMismatch" });
      return;
    }
    if (selectedInvoices.length > 0 && data.amount > selectedBalance) {
      setError("amount", { type: "validate", message: "m18.recordDialog.amountExceedsBalance" });
      return;
    }
    try {
      const result = await recordPayment.mutateAsync({ ...data, deviceId: null });
      toast.show({
        tone: result.queued ? "info" : "success",
        title: t(result.queued ? "m18.payment.queuedToast" : "m18.recordDialog.created"),
      });
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiRequestError && error.error.code === "invalid_request") {
        applyServerDetails(error.error.details, setError);
      } else {
        setError("root", { type: "server", message: "m18.recordDialog.saveFailed" });
        toast.show({ tone: "danger", title: t("m18.recordDialog.saveFailed") });
      }
    }
  });

  const invoiceErr = errText(errors.invoiceIds, "m18.recordDialog.invoicesRequired", t);
  const amountFb: MessageKey =
    amountText.trim() === "" ? "common.required" : "m18.recordDialog.amountInvalid";
  const dateFb: MessageKey =
    receivedAtLocal.trim() === "" ? "common.required" : "m18.recordDialog.invalidDate";
  const rootErr = errText(errors.root, "m18.recordDialog.invalidRequest", t);
  const ownNote = own.isError
    ? "common.find.failed"
    : own.data
      ? "m18.recordDialog.noOpenInvoices"
      : "common.loading";
  const balText = formatMoney(selectedBalance, activeCurrency, safeLocale);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t("m18.recordDialog.title")}
      description={t("m18.recordDialog.description")}
      footer={
        <>
          {!online && (
            <p role="status" className="me-auto text-body-sm text-text-secondary">
              {t("m18.recordDialog.offlineHint")}
            </p>
          )}
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            form="m18-record-payment-form"
            loading={recordPayment.isPending}
            disabled={openInvoices.length === 0}
          >
            {t("m18.recordDialog.submit")}
          </Button>
        </>
      }
    >
      {openInvoices.length === 0 && !lookUp ? (
        <p className="text-body-sm text-text-muted">{t("m18.recordDialog.noOpenInvoices")}</p>
      ) : (
        <form
          id="m18-record-payment-form"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="space-y-4"
        >
          {rootErr && (
            <p
              role="alert"
              className="rounded-md border border-danger bg-danger-subtle px-3 py-2 text-body-sm font-medium text-danger-text"
            >
              {rootErr}
            </p>
          )}
          <PaymentLearnerField
            value={activeGroup?.learnerId ?? selectedLearnerId}
            learners={learnerGroups}
            lookUp={lookUp}
            onChange={onLearnerChange}
          />
          <PaymentInvoices
            invoices={learnerInvoices}
            selectedIds={selectedIds}
            locale={safeLocale}
            balance={selectedInvoices.length > 0 ? balText : null}
            note={
              lookUp && selectedLearnerId !== "" && learnerInvoices.length === 0 ? t(ownNote) : null
            }
            error={invoiceErr}
            onToggle={toggleInvoice}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              type="text"
              inputMode="decimal"
              numeric
              required
              label={t("m18.recordDialog.amount", { currency: activeCurrency })}
              value={amountText}
              error={errText(errors.amount, amountFb, t)}
              onChange={(event) => {
                setAmountText(event.target.value);
                syncAmount(activeCurrency, event.target.value);
              }}
            />
            <Select
              label={t("m18.recordDialog.method")}
              required
              options={methodOptions}
              error={errText(errors.method, "m18.recordDialog.invalidMethod", t)}
              {...register("method")}
            />
          </div>
          <Input
            type="datetime-local"
            required
            label={t("m18.recordDialog.receivedAt")}
            value={receivedAtLocal}
            error={errText(errors.receivedAt, dateFb, t)}
            onChange={(event) => {
              setReceivedAtLocal(event.target.value);
              setValue("receivedAt", toUtcIso(event.target.value) ?? "", {
                shouldValidate: errors.receivedAt !== undefined,
              });
            }}
          />
        </form>
      )}
    </Modal>
  );
}
