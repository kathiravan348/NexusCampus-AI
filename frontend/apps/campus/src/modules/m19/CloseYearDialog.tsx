import type { FinancialYear, FinancialYearClosing, LedgerAccount } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useCloseFinancialYear, useFinancialYearClosing } from "@nexus/services";
import { Button, Modal, Select, Skeleton, useToast } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { FormAlert, refusedPath } from "../m15/structureForm";

const REFUSED: Readonly<Record<string, MessageKey>> = {
  earlierYearOpen: "m19.close.earlierOpen",
  ended: "m19.close.notEnded",
  nextYearId: "m19.close.noNextYear",
  entryCount: "m19.close.changed",
  currencies: "m19.close.differs",
};

export interface CloseYearDialogProps {
  readonly year: FinancialYear;
  readonly accounts: readonly LedgerAccount[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Shows the totals of a year and closes it into the next one (NEX-808). */
export function CloseYearDialog({ year, accounts, online, onClose }: CloseYearDialogProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const { mutateAsync: work, isPending: working } = useFinancialYearClosing();
  const close = useCloseFinancialYear();
  const [closing, setClosing] = useState<FinancialYearClosing | null>(null);
  const [target, setTarget] = useState("");
  const [alert, setAlert] = useState<MessageKey | null>(null);

  useEffect(() => {
    let left = false;
    work(year.id).then(
      (answer) => !left && setClosing(answer),
      () => !left && setAlert("m19.close.failed"),
    );
    return () => {
      left = true;
    };
  }, [work, year.id]);

  const byId = new Map(accounts.map((row) => [row.id, row]));
  const equity = accounts.filter(
    (row) => row.institutionId === year.institutionId && row.kind === "equity" && row.active,
  );
  const needsAccount = closing?.currencies.some((row) => row.result !== 0) ?? false;
  const blocked: MessageKey | null = closing?.earlierYearOpen
    ? "m19.close.earlierOpen"
    : closing && !closing.ended
      ? "m19.close.notEnded"
      : closing && closing.nextYearId === null
        ? "m19.close.noNextYear"
        : null;
  const waiting = closing ? closing.unsettled.invoices + closing.unsettled.refunds : 0;

  async function submit() {
    if (!closing) return;
    setAlert(null);
    try {
      await close.mutateAsync({
        id: year.id,
        input: { entryCount: closing.entryCount, resultAccountId: target || null },
      });
      toast.show({ tone: "success", title: t("m19.close.done", { name: year.name }) });
      onClose();
    } catch (error) {
      const path = refusedPath(error)?.path ?? "";
      setAlert(REFUSED[path] ?? "m19.close.failed");
      // New entries came in: show the totals that are true now.
      if (path === "entryCount") setClosing(await work(year.id).catch(() => null));
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={t("m19.close.title", { name: year.name })}
      description={t("m19.close.intro")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            loading={close.isPending}
            disabled={
              !online || !closing || blocked !== null || working || (needsAccount && !target)
            }
            onClick={() => void submit()}
          >
            {t("m19.close.button")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormAlert messageKey={alert ?? blocked} />
        {!closing && !alert && (
          <div role="status" aria-label={t("common.loading")}>
            <Skeleton className="h-24 w-full" />
          </div>
        )}
        {closing && (
          <>
            <p className="text-body text-text-primary">
              {t("m19.close.entries", { count: closing.entryCount })}
            </p>
            {waiting > 0 && (
              <p className="text-body-sm text-text-secondary">
                {t("m19.close.unsettled", { ...closing.unsettled })}
              </p>
            )}
            {closing.currencies.map((row) => (
              <section
                key={row.currency}
                aria-label={row.currency}
                className="space-y-3 rounded-md border border-border-default bg-bg-raised p-3"
              >
                <h3 className="text-body font-semibold">{row.currency}</h3>
                <dl className="grid grid-cols-2 gap-2 text-body-sm sm:grid-cols-3">
                  {(
                    [
                      ["m19.kind.income", row.income],
                      ["m19.kind.expense", row.expense],
                      ["m19.close.result", row.result],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-text-secondary">{t(label)}</dt>
                      <dd className="font-mono tabular-nums">
                        {formatMoney(value, row.currency, local)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <ul className="space-y-1 text-body-sm">
                  {row.accounts.map(({ accountId, balance }) => {
                    const account = byId.get(accountId);
                    return (
                      <li key={accountId} className="flex flex-wrap justify-between gap-x-3">
                        <span className="break-words">
                          {account
                            ? `${account.code} — ${account.name}`
                            : t("m19.account.unavailable")}
                        </span>
                        <span className="font-mono tabular-nums">
                          {t(balance > 0 ? "m19.line.debit" : "m19.line.credit")} ·{" "}
                          {formatMoney(Math.abs(balance), row.currency, local)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {row.nextYearHasOpening && (
                  <p className="text-body-sm text-text-secondary">{t("m19.close.compared")}</p>
                )}
              </section>
            ))}
            {needsAccount && (
              <Select
                label={t("m19.close.resultAccount")}
                description={t("m19.close.resultHint")}
                required
                placeholder={t("common.selectOption")}
                value={target}
                options={equity.map((row) => ({
                  value: row.id,
                  label: `${row.code} — ${row.name}`,
                }))}
                onChange={(event) => setTarget(event.target.value)}
              />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
