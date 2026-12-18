import type { ConsentDecision, TripConsent } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useTripConsents, useTrips } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./TripsTab";

const DECISION_TONE: Readonly<Record<ConsentDecision, "success" | "danger" | "warning">> = {
  given: "success",
  refused: "danger",
  withdrawn: "warning",
};

/**
 * Guardian consents (M66, `m66.trips.read`).
 * Renders rows strictly as the server scopes them; never renders `guardianPersonId` or `paperFileId` (V-2, V-7).
 */
export function ConsentsTab() {
  const t = useText();
  const [tripId, setTripId] = useState("");

  const trips = useTrips();
  const consents = useTripConsents(tripId === "" ? {} : { tripId });

  const tripTitles = useMemo(
    () => new Map((trips.data?.items ?? []).map((trip) => [trip.id, trip.title])),
    [trips.data],
  );

  const tripOptions = [
    { value: "", label: t("m66.filter.allTrips") },
    ...(trips.data?.items ?? []).map((trip) => ({ value: trip.id, label: trip.title })),
  ];

  const sorted = consents.data
    ? [...consents.data.items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    : null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m66.tab.consents")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m66.filter.trip")}
          options={tripOptions}
          value={tripId}
          onChange={(event) => setTripId(event.target.value)}
        />
      </div>
      {!sorted ? (
        <TimeQueryState query={consents} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m66.tab.consents")} className="space-y-3">
          {sorted.map((consent) => (
            <ConsentRow
              key={consent.id}
              consent={consent}
              tripTitle={tripTitles.get(consent.tripId) ?? t("m66.trip.unknown")}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ConsentRow({
  consent,
  tripTitle,
}: {
  readonly consent: TripConsent;
  readonly tripTitle: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", consent.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-text-primary">{tripTitle}</span>
        <Badge tone="neutral">{t("m66.trip.version", { version: consent.tripVersion })}</Badge>
        <Badge tone={DECISION_TONE[consent.decision]}>
          {t(`m66.consent.decision.${camel(consent.decision)}`)}
        </Badge>
        <Badge tone="neutral">{t(`m66.consent.signature.${camel(consent.signatureMethod)}`)}</Badge>
        {consent.medicalNoteShared && <Badge tone="info">{t("m66.consent.medicalShared")}</Badge>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>{learnerName}</span>
        <span>{formatDateTime(consent.at, { locale: safeLocale, timeZone })}</span>
      </div>
    </li>
  );
}
