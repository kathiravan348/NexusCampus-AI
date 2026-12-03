import { PackPurchaseInputSchema } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useFeeInvoices,
  useLearners,
  usePackPurchases,
  useRecordPackPurchase,
  useSessionPacks,
} from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { usePlanLearnerName } from "../m38/SupportPlanList";

/** Invoices a paid pack may not name (D108): never issued, cancelled or written off. */
const UNUSABLE = new Set(["draft", "void", "written_off"]);

/**
 * Record a learner's session pack (NEX-309, D108). A paid pack names an existing M18 fee invoice of that learner in
 * the pack's currency; a free pack names none. M41 never takes a payment (D87). Online only.
 */
export function PackPurchaseForm() {
  const t = useText();
  const prefix = useId();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const online = useOnline();
  const name = usePlanLearnerName();
  const learners = useLearners();
  const packs = useSessionPacks();
  const purchases = usePackPurchases();
  const record = useRecordPackPurchase();
  const [learnerId, setLearnerId] = useState("");
  const [packId, setPackId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const invoices = useFeeInvoices(learnerId || null);

  const pack = packs.data?.items.find((row) => row.id === packId);
  const paid = (pack?.price ?? 0) > 0;
  const used = new Set(purchases.data?.items.map((row) => row.feeInvoiceId));
  const usable = (invoices.data?.items ?? []).filter(
    (row) =>
      row.learnerId === learnerId &&
      row.currency === pack?.currency &&
      !UNUSABLE.has(row.status) &&
      !used.has(row.id),
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (record.isPending) return;
    const parsed = PackPurchaseInputSchema.safeParse({
      packId,
      learnerId,
      feeInvoiceId: paid ? invoiceId || null : null,
    });
    if (!parsed.success || (paid && !invoiceId)) return setError("m41.purchase.choose");
    setError(null);
    setSaved(false);
    try {
      await record.mutateAsync(parsed.data);
      setSaved(true);
      setPackId("");
      setInvoiceId("");
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : 0;
      setError(
        status === 409
          ? "m41.purchase.conflict"
          : status === 422
            ? "m41.purchase.invalid"
            : "m41.action.failed",
      );
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => void submit(e)}
      aria-labelledby={prefix + "title"}
      className="space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
    >
      <h2 id={prefix + "title"} className="text-section-title font-semibold text-text-primary">
        {t("m41.purchase.title")}
      </h2>
      <Select
        label={t("m41.purchase.learner")}
        value={learnerId}
        onChange={(e) => {
          setLearnerId(e.target.value);
          setInvoiceId("");
        }}
        placeholder={t("m41.purchase.learnerPlaceholder")}
        options={(learners.data?.items ?? [])
          .filter((row) => row.status === "enrolled")
          .map((row, index) => ({ value: row.id, label: name(row.id, index) }))}
      />
      <Select
        label={t("m41.purchase.pack")}
        value={packId}
        onChange={(e) => {
          setPackId(e.target.value);
          setInvoiceId("");
        }}
        placeholder={t("m41.purchase.packPlaceholder")}
        options={(packs.data?.items ?? [])
          .filter((row) => row.active)
          .map((row) => ({
            value: row.id,
            label: t("m41.purchase.packOption", {
              pack: row.name,
              price:
                row.price === 0
                  ? t("m41.purchase.free")
                  : formatMoney(row.price, row.currency, safe),
            }),
          }))}
      />
      {paid && (
        <Select
          label={t("m41.purchase.invoice")}
          value={invoiceId}
          onChange={(e) => setInvoiceId(e.target.value)}
          placeholder={t(
            usable.length === 0 ? "m41.purchase.noInvoice" : "m41.purchase.invoicePlaceholder",
          )}
          options={usable.map((row) => ({
            value: row.id,
            label: t("m41.purchase.invoiceOption", {
              number: row.invoiceNumber,
              total: formatMoney(row.total, row.currency, safe),
            }),
          }))}
        />
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {saved && (
        <p role="status" className="text-body-sm text-text-primary">
          {t("m41.purchase.saved")}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m41.action.offline")}</p>}
      <Button type="submit" className="min-h-11" disabled={!online || record.isPending}>
        {record.isPending ? t("m41.action.saving") : t("m41.purchase.submit")}
      </Button>
    </form>
  );
}
