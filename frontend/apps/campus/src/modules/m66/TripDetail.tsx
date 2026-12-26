import type { Trip, TripRollCall, TripRollCallStatus, TripVersion } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useTripRollCalls, useTripVersions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useMemo } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM66Permission } from "./actionError";
import { JourneyCheckpointsSection } from "./JourneyCheckpointsSection";
import { MedicalSummarySection } from "./MedicalSummarySection";
import { OccasionSyncCard } from "./OccasionPicker";
import { RiskAssessmentsSection } from "./RiskAssessments";
import { RollCallForm } from "./RollCallForm";
import { TripGroups } from "./TripGroups";
import { TripMessages } from "./TripMessages";
import { TripMovements } from "./TripMovements";
import { TripReadiness } from "./TripReadiness";
import { TripStays } from "./TripStays";
import { TripTravel } from "./TripTravel";
import type { StaffOption } from "./TripDialogs";
import { NewVersionDialog } from "./VersionDialogs";
import { TripStatusActions } from "./TripStatusActions";

const ROLL_STATUS_TONE: Readonly<Record<TripRollCallStatus, "success" | "danger" | "info">> = {
  present: "success",
  missing: "danger",
  with_guardian: "info",
};

/**
 * Opened trip detail (M66): current version with itinerary, earlier versions, risk assessments
 * (only requested for managers and trip staff; 404 renders nothing), and roll calls as scoped by server.
 */
export function TripDetail({
  trip,
  canViewRisks,
  isTripLeader,
  isTripStaff,
  staffOptions,
  onNotice,
}: {
  readonly trip: Trip;
  readonly canViewRisks: boolean;
  readonly isTripLeader: boolean;
  readonly isTripStaff: boolean;
  readonly staffOptions: readonly StaffOption[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecordRollCall = useM66Permission("m66.rollcall.record");
  const canViewMedical =
    isTripLeader && canRecordRollCall && (trip.status === "confirmed" || trip.status === "running");
  const versions = useTripVersions({ tripId: trip.id });
  const rollCalls = useTripRollCalls({ tripId: trip.id });
  const staffName = useStaffName();

  const versionById = useMemo(
    () => new Map((versions.data?.items ?? []).map((v) => [v.id, v.version])),
    [versions.data],
  );

  const orderedVersions = useMemo(
    () => [...(versions.data?.items ?? [])].sort((a, b) => a.version - b.version),
    [versions.data],
  );
  const current =
    orderedVersions.find((v) => v.version === trip.currentVersion) ??
    orderedVersions[orderedVersions.length - 1];
  const earlier = current ? orderedVersions.filter((v) => v.id !== current.id).reverse() : [];

  return (
    <div className="space-y-4 border-t border-border-default pt-3 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <TripStatusActions trip={trip} onNotice={onNotice} />
        <NewVersionDialog
          trip={trip}
          {...(current ? { currentVersion: current } : {})}
          onNotice={onNotice}
        />
      </div>
      {!versions.data ? (
        <TimeQueryState query={versions} />
      ) : !current ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <>
          <CurrentVersionBlock version={current} />
          {earlier.length > 0 && <EarlierVersionsBlock versions={earlier} />}
        </>
      )}

      <TripMessages trip={trip} />

      {canViewRisks && trip.status !== "completed" && trip.status !== "cancelled" && (
        <TripReadiness trip={trip} />
      )}

      {canViewRisks && <OccasionSyncCard trip={trip} onNotice={onNotice} />}

      {canViewRisks && (
        <RiskAssessmentsSection
          tripId={trip.id}
          versionById={versionById}
          staffName={staffName}
          onNotice={onNotice}
        />
      )}

      {canViewMedical && <MedicalSummarySection tripId={trip.id} />}

      <TripGroups trip={trip} canViewStaff={canViewRisks} onNotice={onNotice} />

      {canViewRisks && <TripTravel trip={trip} staffOptions={staffOptions} onNotice={onNotice} />}

      {canViewRisks && current?.overnight && <TripStays trip={trip} onNotice={onNotice} />}

      {canViewRisks && <JourneyCheckpointsSection tripId={trip.id} onNotice={onNotice} />}

      {canViewRisks && <TripMovements trip={trip} onNotice={onNotice} />}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium text-text-primary">{t("m66.rollCall.heading")}</h4>
          <RollCallForm trip={trip} isTripStaff={isTripStaff} onNotice={onNotice} />
        </div>
        {!rollCalls.data ? (
          <TimeQueryState query={rollCalls} />
        ) : rollCalls.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m66.rollCall.heading")} className="space-y-2">
            {rollCalls.data.items.map((rc) => (
              <RollCallRow key={rc.id} rollCall={rc} staffName={staffName} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CurrentVersionBlock({ version }: { readonly version: TripVersion }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const cost =
    version.costPerLearner === 0
      ? t("m66.version.free")
      : formatMoney(version.costPerLearner, version.currency, safeLocale);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.version.currentHeading")}</h4>
        {version.overnight && <Badge tone="info">{t("m66.version.overnight")}</Badge>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
        <span>{t("m66.version.destination", { place: version.destination })}</span>
        <span>
          {t("m66.version.departs", {
            time: formatDateTime(version.departsAt, { locale: safeLocale, timeZone }),
          })}
        </span>
        <span>
          {t("m66.version.returns", {
            time: formatDateTime(version.returnsAt, { locale: safeLocale, timeZone }),
          })}
        </span>
        <span>{t("m66.version.cost", { amount: cost })}</span>
      </div>
      {version.changeSummary !== null && (
        <p className="text-text-secondary">
          {t("m66.version.changeSummary", { summary: version.changeSummary })}
        </p>
      )}
      <div className="space-y-1">
        <p className="font-medium text-text-primary">{t("m66.version.itinerary")}</p>
        <ol aria-label={t("m66.version.itinerary")} className="space-y-1.5">
          {version.itinerary.map((stop, index) => (
            <li
              key={`${stop.at}-${index}`}
              className="min-w-0 rounded-md border border-border-default p-2"
            >
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                <span className="font-medium text-text-primary">
                  {formatDateTime(stop.at, { locale: safeLocale, timeZone })}
                </span>
                <span className="font-medium text-text-primary">{stop.place}</span>
                <span className="text-text-secondary">{stop.activity}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function EarlierVersionsBlock({ versions }: { readonly versions: readonly TripVersion[] }) {
  const t = useText();
  return (
    <div className="space-y-1.5">
      <h4 className="font-medium text-text-primary">{t("m66.version.earlierHeading")}</h4>
      <ul aria-label={t("m66.version.earlierHeading")} className="space-y-1.5">
        {versions.map((v) => (
          <li key={v.id} className="min-w-0 rounded-md border border-border-default p-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{t("m66.trip.version", { version: v.version })}</Badge>
              <span className="text-text-secondary">
                {v.changeSummary ?? t("m66.version.initial")}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RollCallRow({
  rollCall,
  staffName,
}: {
  readonly rollCall: TripRollCall;
  readonly staffName: (id: string) => string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className="min-w-0 space-y-2 rounded-md border border-border-default p-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-text-primary">{rollCall.point}</span>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-text-secondary">
          <span>{formatDateTime(rollCall.takenAt, { locale: safeLocale, timeZone })}</span>
          <span>
            {t("m66.rollCall.takenBy", { name: staffName(rollCall.takenByStaffProfileId) })}
          </span>
        </div>
      </div>
      <ul aria-label={t("m66.rollCall.marks")} className="space-y-1">
        {rollCall.marks.map((mark) => (
          <RollCallMarkRow key={mark.learnerId} learnerId={mark.learnerId} status={mark.status} />
        ))}
      </ul>
    </li>
  );
}

function RollCallMarkRow({
  learnerId,
  status,
}: {
  readonly learnerId: string;
  readonly status: TripRollCallStatus;
}) {
  const t = useText();
  const learnerName = usePatientName("learner", learnerId);

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default px-2.5 py-1.5">
      <span className="font-medium text-text-primary">{learnerName}</span>
      <Badge tone={ROLL_STATUS_TONE[status]}>{t(`m66.rollCall.status.${camel(status)}`)}</Badge>
    </li>
  );
}
