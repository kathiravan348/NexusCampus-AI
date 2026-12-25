import type { FeePlan, FeeRefundStatus } from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useConcessions,
  useFeeHeads,
  useFeePayments,
  useFeePlans,
  useFeeRefunds,
  useLocaleSettings,
  useTenant,
} from "@nexus/services";
import { Badge, Button, Card, EmptyState, Skeleton, type BadgeProps } from "@nexus/ui-core";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { ConcessionsCard } from "./ConcessionsCard";
import { HeadsCard } from "./HeadsCard";
import { PlanDialog } from "./PlanDialog";

type BadgeTone = NonNullable<BadgeProps["tone"]>;

const REFUND_STATUS: Readonly<Record<FeeRefundStatus, readonly [MessageKey, BadgeTone]>> = {
  requested: ["m18.refundStatus.requested", "warning"],
  approved: ["m18.refundStatus.approved", "info"],
  paid: ["m18.refundStatus.paid", "success"],
  rejected: ["m18.refundStatus.rejected", "danger"],
};

export interface PlansTabProps {
  /** The viewer may change heads, plans and concessions (`m18.fees.manage`). */
  readonly canManage?: boolean;
}

/**
 * Staff-only overview of fee heads, plans, concessions and refunds.
 * Personal reason fields on concessions and refunds are intentionally omitted (V-7).
 */
export function PlansTab({ canManage = false }: PlansTabProps) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const [plan, setPlan] = useState<FeePlan | "new" | null>(null);
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const heads = useFeeHeads();
  const plans = useFeePlans();
  const concessions = useConcessions();
  const refunds = useFeeRefunds();
  const payments = useFeePayments();
  const localeSettings = useLocaleSettings();

  const headsById = useMemo(
    () => new Map((heads.data?.items ?? []).map((head) => [head.id, head])),
    [heads.data],
  );
  const paymentCurrencies = useMemo(
    () => new Map((payments.data?.items ?? []).map((row) => [row.id, row.currency])),
    [payments.data],
  );

  const loading =
    (heads.isPending && !heads.data) ||
    (plans.isPending && !plans.data) ||
    (concessions.isPending && !concessions.data) ||
    (refunds.isPending && !refunds.data);
  const failed =
    (heads.isError && !heads.data) ||
    (plans.isError && !plans.data) ||
    (concessions.isError && !concessions.data) ||
    (refunds.isError && !refunds.data);

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label={t("common.loading")}>
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }

  if (failed) {
    return (
      <EmptyState
        tone="error"
        title={t("m18.plans.error")}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              void heads.refetch();
              void plans.refetch();
              void concessions.refetch();
              void refunds.refetch();
            }}
          >
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  const fallbackCurrency = localeSettings.data?.currency ?? plans.data?.items[0]?.currency ?? null;
  const formatBps = (bps: number) =>
    t("m18.plans.percentValue", {
      value: formatNumber(bps / 100, safeLocale, { maximumFractionDigits: 2 }),
    });

  const headList = heads.data?.items ?? [];
  const planList = plans.data?.items ?? [];
  const concessionList = concessions.data?.items ?? [];
  const refundList = refunds.data?.items ?? [];

  const institutions = tenant.data?.institutions ?? [];
  return (
    <div className="space-y-4">
      <HeadsCard heads={headList} institutions={institutions} canManage={canManage} />

      <Card title={t("m18.plans.plansTitle")}>
        {canManage && (
          <Button
            size="sm"
            variant="secondary"
            className="mb-3"
            disabled={!online || institutions.length === 0}
            onClick={() => setPlan("new")}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m18.setup.addPlan")}
          </Button>
        )}
        {planList.length === 0 ? (
          <p className="text-body-sm text-text-muted">{t("m18.plans.plansEmpty")}</p>
        ) : (
          <div className="space-y-4">
            {planList.map((row) => (
              <section
                key={row.id}
                className="space-y-3 rounded-md border border-border-default bg-bg-raised p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words text-body font-semibold text-text-primary">
                    {row.name}
                  </h3>
                  <Badge tone="brand">{row.currency}</Badge>
                  {canManage && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ms-auto"
                      disabled={!online}
                      aria-label={t("m15.write.editNamed", { name: row.name })}
                      onClick={() => setPlan(row)}
                    >
                      {t("common.edit")}
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <h4 className="text-label uppercase text-text-muted rtl:tracking-normal">
                      {t("m18.plans.planLines")}
                    </h4>
                    <ul className="space-y-1">
                      {row.lines.map((line) => (
                        <li
                          key={line.feeHeadId}
                          className="flex items-center justify-between gap-2 text-body-sm"
                        >
                          <span className="min-w-0 break-words text-text-primary">
                            {headsById.get(line.feeHeadId)?.name ?? line.feeHeadId}
                          </span>
                          <span className="shrink-0 font-mono text-number-sm text-text-secondary tabular-nums">
                            {formatMoney(line.amount, row.currency, safeLocale)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-label uppercase text-text-muted rtl:tracking-normal">
                      {t("m18.plans.instalments")}
                    </h4>
                    <ul className="space-y-1">
                      {row.instalments.map((inst) => (
                        <li
                          key={inst.code}
                          className="flex flex-wrap items-center justify-between gap-2 text-body-sm"
                        >
                          <span className="font-mono text-number-sm text-text-primary">
                            {inst.code}
                          </span>
                          <span className="text-text-secondary">
                            {formatDate(inst.dueOn, { locale: safeLocale })}
                          </span>
                          <span className="font-mono text-number-sm text-text-secondary tabular-nums">
                            {formatBps(inst.sharePercentBasisPoints)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ConcessionsCard
          concessions={concessionList}
          plans={planList}
          fallbackCurrency={fallbackCurrency}
          canManage={canManage}
        />

        <Card title={t("m18.plans.refundsTitle")}>
          {refundList.length === 0 ? (
            <p className="text-body-sm text-text-muted">{t("m18.plans.refundsEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {refundList.map((refund) => {
                const [statusKey, statusTone] = REFUND_STATUS[refund.status];
                const currency = paymentCurrencies.get(refund.paymentId) ?? fallbackCurrency;
                return (
                  <li
                    key={refund.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-bg-raised p-3"
                  >
                    <span className="font-mono text-number-sm font-semibold text-text-primary tabular-nums">
                      {currency
                        ? formatMoney(refund.amount, currency, safeLocale)
                        : formatNumber(refund.amount, safeLocale)}
                    </span>
                    <Badge tone={statusTone}>{t(statusKey)}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {plan !== null && (
        <PlanDialog
          plan={plan === "new" ? null : plan}
          heads={headList}
          institutions={institutions}
          online={online}
          onClose={() => setPlan(null)}
        />
      )}
    </div>
  );
}
