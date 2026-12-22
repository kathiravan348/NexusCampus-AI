import type { AllergySeverity, TripMedicalSummary } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { ApiRequestError, useTripMedicalSummaries } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { m66ErrorKey } from "./actionError";

const SEVERITY_TONE: Readonly<Record<AllergySeverity, "neutral" | "warning" | "danger">> = {
  mild: "neutral",
  moderate: "warning",
  severe: "danger",
  anaphylaxis: "danger",
};

function isOutsideTripDates(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.status === 403 &&
    (error.error.details ?? []).some((d) => d.path === "outside_trip_dates")
  );
}

/**
 * Trip leader's medical summary section (M66, NEX-727, D233).
 * Loads only when the leader clicks **Show medical summary** (each read is audited).
 * Closing it, or going offline, unmounts the content so the data is dropped from memory (`gcTime: 0`).
 * Never persisted, prefetched, exported, printed or sent to AI; no health value in errors or `aria-live`.
 */
export function MedicalSummarySection({ tripId }: { readonly tripId: string }) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!online && open) setOpen(false);
  }, [online, open]);

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.medical.heading")}</h4>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open && online}
            disabled={!online}
            onClick={() => setOpen((prev) => !prev)}
          >
            {t(open && online ? "m66.medical.hide" : "m66.medical.show")}
          </Button>
          {!online && (
            <span className="text-body-sm text-text-secondary">{t("m66.action.offline")}</span>
          )}
        </div>
      </div>
      {open && online && <MedicalSummaryContent tripId={tripId} />}
    </section>
  );
}

function MedicalSummaryContent({ tripId }: { readonly tripId: string }) {
  const t = useText();
  const summary = useTripMedicalSummaries(tripId);

  if (summary.isError) {
    if (isOutsideTripDates(summary.error)) {
      return <p className="text-body-sm text-text-secondary">{t("m66.medical.outsideDates")}</p>;
    }
    return (
      <EmptyState
        tone="error"
        title={t(m66ErrorKey(summary.error))}
        action={
          <Button type="button" onClick={() => void summary.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  if (!summary.data) {
    return <TimeQueryState query={summary} />;
  }

  return (
    <div className="space-y-2">
      <p className="text-body-sm text-text-secondary">{t("m66.medical.consentNote")}</p>
      {summary.data.items.length === 0 ? (
        <EmptyState title={t("m66.medical.empty")} />
      ) : (
        <ul aria-label={t("m66.medical.heading")} className="space-y-2">
          {summary.data.items.map((item) => (
            <MedicalSummaryRow key={item.learnerId} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MedicalSummaryRow({ item }: { readonly item: TripMedicalSummary }) {
  const t = useText();
  const learnerName = usePatientName("learner", item.learnerId);

  return (
    <li className="min-w-0 space-y-2 break-words rounded-md border border-border-default p-2.5">
      <p className="font-medium text-text-primary">{learnerName}</p>
      <div className="space-y-1">
        <p className="font-medium text-text-primary">{t("m66.medical.allergies")}</p>
        {item.allergies.length === 0 ? (
          <p className="text-text-secondary">{t("m66.medical.noAllergies")}</p>
        ) : (
          <ul aria-label={t("m66.medical.allergies")} className="space-y-1">
            {item.allergies.map((allergy, index) => (
              <li
                key={`${allergy.allergen}-${index}`}
                className="min-w-0 space-y-0.5 rounded-md border border-border-default p-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-text-primary">{allergy.allergen}</span>
                  <Badge tone={SEVERITY_TONE[allergy.severity]}>
                    {t(`m61.allergy.severity.${allergy.severity}`)}
                  </Badge>
                </div>
                {allergy.reaction !== null && (
                  <p className="text-text-secondary">
                    {t("m61.allergy.reaction", { reaction: allergy.reaction })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-1">
        <p className="font-medium text-text-primary">{t("m66.medical.medication")}</p>
        {item.medications.length === 0 ? (
          <p className="text-text-secondary">{t("m66.medical.noMedication")}</p>
        ) : (
          <ul aria-label={t("m66.medical.medication")} className="space-y-1">
            {item.medications.map((med, index) => (
              <li
                key={`${med.name}-${index}`}
                className="min-w-0 space-y-0.5 rounded-md border border-border-default p-2"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-text-primary">{med.name}</span>
                  <span className="text-text-secondary">{med.dose}</span>
                  <Badge tone="neutral">{t(`m61.medication.route.${med.route}`)}</Badge>
                  <Badge tone="neutral">
                    {t(`m61.medication.schedule.${camel(med.schedule)}`)}
                  </Badge>
                </div>
                <p className="text-text-secondary">{med.instructions}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
