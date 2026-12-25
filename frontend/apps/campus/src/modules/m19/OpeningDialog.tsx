import {
  CurrencyCodeSchema,
  OpeningBalancesInputSchema,
  type FinancialYear,
  type LedgerAccount,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useLocaleSettings, usePostOpeningBalances } from "@nexus/services";
import { Input, Modal, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";
import { majorToMinor } from "../m18/PaymentsTab";

const FORM = "m19-opening-form";
type Side = "debit" | "credit";

export interface OpeningDialogProps {
  readonly year: FinancialYear;
  readonly accounts: readonly LedgerAccount[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** The balances a year starts with, in one currency (NEX-808). */
export function OpeningDialog({ year, accounts, online, onClose }: OpeningDialogProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const settings = useLocaleSettings(year.institutionId);
  const post = usePostOpeningBalances();
  const [typed, setTyped] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Readonly<Record<string, string>>>({});
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const currencyText = typed ?? settings.data?.currency ?? "";
  const currency = CurrencyCodeSchema.safeParse(currencyText.trim().toUpperCase());
  const rows = accounts
    .filter(
      (row) =>
        row.institutionId === year.institutionId &&
        row.active &&
        ["asset", "liability", "equity"].includes(row.kind),
    )
    .sort((a, b) => a.code.localeCompare(b.code));
  const read = (id: string, side: Side) => {
    const text = (amounts[`${id}.${side}`] ?? "").trim();
    return text === "" || !currency.success ? 0 : majorToMinor(text, currency.data);
  };
  const lines = rows
    .map((row) => ({
      accountId: row.id,
      debit: read(row.id, "debit"),
      credit: read(row.id, "credit"),
    }))
    .filter((line) => line.debit !== 0 || line.credit !== 0);
  const total = (side: Side) => lines.reduce((sum, line) => sum + line[side], 0);
  const input = OpeningBalancesInputSchema.safeParse({
    currency: currency.success ? currency.data : currencyText,
    lines,
  });
  const money = (value: number) =>
    currency.success && Number.isSafeInteger(value)
      ? formatMoney(value, currency.data, local)
      : "–";

  async function save() {
    if (!input.success) return;
    setAlert(null);
    try {
      await post.mutateAsync({ id: year.id, input: input.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      setAlert(
        refusedPath(error)?.path === "currency"
          ? "m19.opening.currencyUsed"
          : "m15.write.saveFailed",
      );
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={t("m19.opening.title", { name: year.name })}
      description={t("m19.opening.intro")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={post.isPending}
          disabled={!input.success}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form
        id={FORM}
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <FormAlert messageKey={alert} />
        <div className="max-w-40">
          <Input
            label={t("m19.post.currency")}
            required
            maxLength={3}
            value={currencyText}
            error={currencyText !== "" && !currency.success ? t("m19.post.currencyErr") : undefined}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        {rows.length === 0 && <p role="status">{t("m19.opening.noAccounts")}</p>}
        {rows.map((row) => (
          <fieldset
            key={row.id}
            className="grid grid-cols-2 gap-3 rounded-md border border-border-default p-3"
          >
            <legend className="px-1 text-body font-semibold break-words">
              {row.code} — {row.name}
            </legend>
            {(["debit", "credit"] as const).map((side) => (
              <Input
                key={side}
                numeric
                inputMode="decimal"
                label={t(`m19.line.${side}`)}
                value={amounts[`${row.id}.${side}`] ?? ""}
                error={
                  Number.isNaN(read(row.id, side)) ? t("m19.opening.amountInvalid") : undefined
                }
                onChange={(event) =>
                  setAmounts({ ...amounts, [`${row.id}.${side}`]: event.target.value })
                }
              />
            ))}
          </fieldset>
        ))}
        <div className="space-y-1" aria-live="polite">
          <p>
            {t("m19.journal.totalDebit")} · {money(total("debit"))}
          </p>
          <p>
            {t("m19.journal.totalCredit")} · {money(total("credit"))}
          </p>
          {lines.length > 0 && !input.success && (
            <p className="text-body-sm text-danger-text">{t("m19.post.balanceError")}</p>
          )}
        </div>
      </form>
    </Modal>
  );
}
