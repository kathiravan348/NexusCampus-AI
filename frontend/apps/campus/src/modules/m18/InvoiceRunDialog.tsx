import {
  FeeInvoiceRunInputSchema,
  type FeeInvoiceRun,
  type FeeInvoiceRunInput,
} from "@nexus/contracts";
import { formatDate, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useClassGroups,
  useFeePlans,
  useNamesOfLearners,
  usePostFeeInvoices,
  usePreviewFeeInvoices,
} from "@nexus/services";
import { Badge, Button, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { LearnerField } from "../../app/PersonField";

export interface InvoiceRunDialogProps {
  readonly onClose: () => void;
}

/** Makes the invoices of one instalment, after showing what each learner will owe (NEX-807). */
export function InvoiceRunDialog({ onClose }: InvoiceRunDialogProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const action = useOnlineAction();
  const preview = usePreviewFeeInvoices();
  const post = usePostFeeInvoices();
  const plans = useFeePlans().data?.items ?? [];
  const groups = useClassGroups().data?.items ?? [];
  const [planId, setPlanId] = useState("");
  const [code, setCode] = useState("");
  const [single, setSingle] = useState(false);
  const [target, setTarget] = useState("");
  const [shown, setShown] = useState<{ input: FeeInvoiceRunInput; run: FeeInvoiceRun } | null>(
    null,
  );

  const plan = plans.find((row) => row.id === planId);
  const classes = groups.filter(
    (row) =>
      row.institutionId === plan?.institutionId &&
      row.academicYearId === plan.academicYearId &&
      (plan.programId === null || row.programId === plan.programId) &&
      (plan.yearLevelId === null || row.yearLevelId === plan.yearLevelId),
  );
  const { names } = useNamesOfLearners((shown?.run.rows ?? []).map((row) => row.learnerId));
  const input = FeeInvoiceRunInputSchema.safeParse({
    feePlanId: planId,
    instalmentCode: code,
    classGroupId: single ? null : target,
    learnerId: single ? target : null,
  });
  const open = shown?.run.rows.filter((row) => !row.billed) ?? [];
  const total = open.reduce((sum, row) => sum + row.total, 0);
  const money = (value: number) =>
    formatMoney(value, shown?.run.currency ?? plan?.currency ?? "INR", safeLocale);
  const date = (value: string) => formatDate(value, { locale: safeLocale });
  /** Another choice makes the shown amounts untrue. */
  const change = (set: () => void) => {
    setShown(null);
    set();
  };

  async function show() {
    if (!input.success) return;
    await action.run(async () => {
      setShown({ input: input.data, run: await preview.mutateAsync(input.data) });
    }, "m18.run.ready");
  }

  async function make() {
    if (!shown) return;
    const ok = await action.run(
      () => post.mutateAsync({ ...shown.input, count: open.length, total }),
      "m18.run.ready",
    );
    if (!ok) return setShown(null);
    toast.show({ tone: "success", title: t("m18.run.made", { count: open.length }) });
    onClose();
  }

  return (
    <Modal
      open
      onOpenChange={(next) => !next && onClose()}
      size="lg"
      title={t("m18.run.title")}
      description={t("m18.run.intro")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {shown && open.length > 0 ? (
            <Button loading={action.busy} disabled={action.disabled} onClick={() => void make()}>
              {t("m18.run.make", { count: open.length })}
            </Button>
          ) : (
            <Button
              loading={action.busy}
              disabled={action.disabled || !input.success}
              onClick={() => void show()}
            >
              {t("m18.run.preview")}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("m18.concession.plan")}
            required
            placeholder={t("common.selectOption")}
            value={planId}
            options={plans.map((row) => ({ value: row.id, label: row.name }))}
            onChange={(event) =>
              change(() => {
                setPlanId(event.target.value);
                setCode("");
                setTarget("");
              })
            }
          />
          <Select
            label={t("m18.run.instalment")}
            required
            placeholder={t("common.selectOption")}
            value={code}
            options={(plan?.instalments ?? []).map((row) => ({
              value: row.code,
              label: `${row.code} · ${date(row.dueOn)}`,
            }))}
            onChange={(event) => change(() => setCode(event.target.value))}
          />
          <Select
            label={t("m18.run.for")}
            required
            value={single ? "learner" : "class"}
            options={[
              { value: "class", label: t("m18.run.forClass") },
              { value: "learner", label: t("m18.run.forLearner") },
            ]}
            onChange={(event) =>
              change(() => {
                setSingle(event.target.value === "learner");
                setTarget("");
              })
            }
          />
          {single ? (
            <LearnerField
              label={t("m18.recordDialog.learner")}
              required
              value={target}
              disabled={!plan}
              {...(plan ? { filter: { institutionId: plan.institutionId } } : {})}
              onChange={(id) => change(() => setTarget(id))}
            />
          ) : (
            <Select
              label={t("m18.run.class")}
              required
              placeholder={t("common.selectOption")}
              value={target}
              options={classes.map((row) => ({ value: row.id, label: row.name }))}
              onChange={(event) => change(() => setTarget(event.target.value))}
            />
          )}
        </div>
        {action.result && (!action.result.ok || !shown) && <ActionResult action={action} />}
        {shown && (
          <section className="space-y-3" aria-label={t("m18.run.preview")}>
            <p role="status" className="text-body font-medium text-text-primary">
              {open.length === 0
                ? t(shown.run.rows.length === 0 ? "m18.run.nobody" : "m18.run.allDone")
                : t("m18.run.summary", {
                    count: open.length,
                    amount: money(total),
                    date: date(shown.run.dueOn),
                  })}
            </p>
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {shown.run.rows.map((row) => {
                const sum = (key: "amount" | "discount" | "tax") =>
                  row.lines.reduce((all, line) => all + line[key], 0);
                return (
                  <li
                    key={row.learnerId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-bg-raised p-3"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-body text-text-primary">
                        {names.get(row.learnerId) ?? row.learnerNumber}
                      </p>
                      <p className="flex flex-wrap gap-x-3 font-mono text-number-sm text-text-secondary tabular-nums">
                        <span>
                          {t("m18.invoices.lineAmount", { amount: money(sum("amount")) })}
                        </span>
                        {sum("discount") > 0 && (
                          <span>
                            {t("m18.invoices.lineDiscount", { amount: money(sum("discount")) })}
                          </span>
                        )}
                        {sum("tax") > 0 && (
                          <span>{t("m18.invoices.lineTax", { amount: money(sum("tax")) })}</span>
                        )}
                      </p>
                    </div>
                    {row.billed ? (
                      <Badge tone="neutral">{t("m18.run.billed")}</Badge>
                    ) : (
                      <span className="font-mono text-number-sm font-semibold text-text-primary tabular-nums">
                        {money(row.total)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
