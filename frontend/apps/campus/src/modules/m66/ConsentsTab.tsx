import type { ConsentDecision, Trip, TripConsent } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useTripConsents, useTrips } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM66Permission } from "./actionError";
import { MissingConsents } from "./ConsentChanges";
import { GiveConsentDialog, isFamilyTrip, WithdrawConsentDialog } from "./ConsentPaymentDialogs";
import { ConsentScanLink } from "./ConsentScanLink";
import { PaperConsentDialog } from "./PaperConsentDialog";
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
  const online = useOnline();
  const canConsent = useM66Permission("m66.consent.give");
  const canManage = useM66Permission("m66.trips.manage");
  const canCount = useM66Permission("m66.rollcall.record");
  const [tripId, setTripId] = useState("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const trips = useTrips();
  const consentsFilter = tripId === "" ? {} : { tripId };
  const paging = usePageState(JSON.stringify(consentsFilter));
  const consents = useTripConsents({ ...consentsFilter, ...pageOf(paging) });

  const tripById = useMemo(
    () => new Map((trips.data?.items ?? []).map((trip) => [trip.id, trip])),
    [trips.data],
  );
  const selectedTrip = tripId ? tripById.get(tripId) : undefined;
  const canRecordPaper = canManage && selectedTrip !== undefined && isFamilyTrip(selectedTrip);

  const tripOptions = [
    { value: "", label: t("m66.filter.allTrips") },
    ...(trips.data?.items ?? []).map((trip) => ({ value: trip.id, label: trip.title })),
  ];

  const sorted = consents.data
    ? [...consents.data.items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m66.tab.consents")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <GiveConsentDialog trips={trips.data?.items ?? []} onNotice={setNotice} />
          <PaperConsentDialog
            {...(selectedTrip ? { trip: selectedTrip } : {})}
            onNotice={setNotice}
          />
          {(canConsent || canRecordPaper) && !online && (
            <p className="text-body-sm text-text-secondary">{t("m66.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="max-w-xs">
        <Select
          label={t("m66.filter.trip")}
          options={tripOptions}
          value={tripId}
          onChange={(event) => setTripId(event.target.value)}
        />
      </div>
      {(canManage || canCount) && selectedTrip && <MissingConsents trip={selectedTrip} />}
      {!sorted ? (
        <TimeQueryState query={consents} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m66.tab.consents")} className="space-y-3">
          {sorted.map((consent) => {
            const trip = tripById.get(consent.tripId);
            return (
              <ConsentRow
                key={consent.id}
                consent={consent}
                trip={trip}
                tripTitle={trip?.title ?? t("m66.trip.unknown")}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={consents.data} loading={consents.isPlaceholderData} />
    </section>
  );
}

function ConsentRow({
  consent,
  trip,
  tripTitle,
  onNotice,
}: {
  readonly consent: TripConsent;
  readonly trip?: Trip;
  readonly tripTitle: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", consent.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text-primary">{tripTitle}</span>
          <Badge tone="neutral">{t("m66.trip.version", { version: consent.tripVersion })}</Badge>
          <Badge tone={DECISION_TONE[consent.decision]}>
            {t(`m66.consent.decision.${camel(consent.decision)}`)}
          </Badge>
          <Badge tone="neutral">
            {t(`m66.consent.signature.${camel(consent.signatureMethod)}`)}
          </Badge>
          {consent.medicalNoteShared && <Badge tone="info">{t("m66.consent.medicalShared")}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConsentScanLink consent={consent} />
          <WithdrawConsentDialog
            consent={consent}
            {...(trip ? { trip } : {})}
            onNotice={onNotice}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>{learnerName}</span>
        <span>{formatDateTime(consent.at, { locale: safeLocale, timeZone })}</span>
      </div>
    </li>
  );
}
