import {
  ExchangeAgreementStatusSchema,
  ExchangeDirectionSchema,
  type ExchangeAgreement,
  type ExchangeAgreementStatus,
  type ExchangeDirection,
  type ExchangeEnrolment,
  type ExchangeEnrolmentStatus,
} from "@nexus/contracts";
import { formatDate, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useExchangeAgreements, useExchangeEnrolments } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card, countryName } from "./LearnersTab";

const STATUS_TONE: Readonly<Record<ExchangeAgreementStatus, "neutral" | "success" | "warning">> = {
  draft: "neutral",
  active: "success",
  expired: "warning",
};

const DIRECTION_TONE: Readonly<Record<ExchangeDirection, "info" | "brand" | "neutral">> = {
  inbound: "info",
  outbound: "brand",
  both: "neutral",
};

const ENROLMENT_TONE: Readonly<
  Record<ExchangeEnrolmentStatus, "neutral" | "info" | "brand" | "success" | "danger">
> = {
  nominated: "neutral",
  accepted: "info",
  in_progress: "brand",
  completed: "success",
  withdrawn: "danger",
};

/**
 * Exchange agreements and enrolments (M69, `m69.international.read`).
 * Enrolments load only when an agreement is opened.
 */
export function ExchangeTab() {
  const t = useText();
  const [status, setStatus] = useState<ExchangeAgreementStatus | "">("");
  const [direction, setDirection] = useState<ExchangeDirection | "">("");
  const [openId, setOpenId] = useState<string | null>(null);

  const agreements = useExchangeAgreements({
    ...(status === "" ? {} : { status }),
    ...(direction === "" ? {} : { direction }),
  });

  const statusOptions = [
    { value: "", label: t("m69.filter.allStatuses") },
    ...ExchangeAgreementStatusSchema.options.map((value) => ({
      value,
      label: t(`m69.exchange.status.${camel(value)}`),
    })),
  ];

  const directionOptions = [
    { value: "", label: t("m69.filter.allDirections") },
    ...ExchangeDirectionSchema.options.map((value) => ({
      value,
      label: t(`m69.exchange.direction.${camel(value)}`),
    })),
  ];

  const rows = agreements.data?.items ?? null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m69.tab.exchange")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m69.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as ExchangeAgreementStatus | "");
              setOpenId(null);
            }}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m69.filter.direction")}
            options={directionOptions}
            value={direction}
            onChange={(event) => {
              setDirection(event.target.value as ExchangeDirection | "");
              setOpenId(null);
            }}
          />
        </div>
      </div>
      {!rows ? (
        <TimeQueryState query={agreements} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m69.exchange.empty")} />
      ) : (
        <ul aria-label={t("m69.tab.exchange")} className="space-y-3">
          {rows.map((agreement) => {
            const open = openId === agreement.id;
            return (
              <AgreementCard
                key={agreement.id}
                agreement={agreement}
                open={open}
                onToggle={() => setOpenId(open ? null : agreement.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AgreementCard({
  agreement,
  open,
  onToggle,
}: {
  readonly agreement: ExchangeAgreement;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{agreement.partnerName}</h3>
            <span className="text-body-sm text-text-secondary">
              {countryName(agreement.partnerCountry, locale)}
            </span>
            <Badge tone={DIRECTION_TONE[agreement.direction]}>
              {t(`m69.exchange.direction.${camel(agreement.direction)}`)}
            </Badge>
            <Badge tone={STATUS_TONE[agreement.status]}>
              {t(`m69.exchange.status.${camel(agreement.status)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
            <span>
              {t("m69.exchange.creditSystemLabel", {
                system: t(`m69.exchange.creditSystem.${camel(agreement.creditSystem)}`),
              })}
            </span>
            <span>
              {t("m69.exchange.seatsPerYear", {
                seats: formatNumber(agreement.seatsPerYear, safeLocale),
              })}
            </span>
            <span>
              {t("m69.exchange.dates", {
                starts: formatDate(agreement.startsOn, { locale: safeLocale, timeZone }),
                ends: formatDate(agreement.endsOn, { locale: safeLocale, timeZone }),
              })}
            </span>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t(open ? "m69.exchange.hideEnrolments" : "m69.exchange.showEnrolments")}
        </Button>
      </div>
      {open && <AgreementEnrolments agreementId={agreement.id} />}
    </li>
  );
}

function AgreementEnrolments({ agreementId }: { readonly agreementId: string }) {
  const t = useText();
  const enrolments = useExchangeEnrolments({ agreementId });
  const rows = enrolments.data?.items ?? null;

  return (
    <div className="space-y-2 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m69.enrolment.heading")}</h4>
      {!rows ? (
        <TimeQueryState query={enrolments} />
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m69.enrolment.empty")}</p>
      ) : (
        <ul aria-label={t("m69.enrolment.heading")} className="space-y-2">
          {rows.map((enrolment) => (
            <EnrolmentItem key={enrolment.id} enrolment={enrolment} />
          ))}
        </ul>
      )}
    </div>
  );
}

function EnrolmentItem({ enrolment }: { readonly enrolment: ExchangeEnrolment }) {
  const t = useText();
  const learnerName = usePatientName("learner", enrolment.learnerId);

  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 break-words rounded-md border border-border-default p-2 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text-primary">{learnerName}</span>
        <span className="text-text-secondary">{enrolment.term}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={DIRECTION_TONE[enrolment.direction]}>
          {t(`m69.exchange.direction.${camel(enrolment.direction)}`)}
        </Badge>
        <Badge tone={ENROLMENT_TONE[enrolment.status]}>
          {t(`m69.enrolment.status.${camel(enrolment.status)}`)}
        </Badge>
      </div>
    </li>
  );
}
