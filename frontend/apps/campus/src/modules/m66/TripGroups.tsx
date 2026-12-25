import type { JourneyParticipant, Trip } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useConfirmStudentLeaderMark,
  useRecordTripPlacement,
  useThisDeviceId,
  useTripGroups,
  useTripJourney,
} from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { m66ErrorKey } from "./actionError";
import { TripGroupDialog } from "./TripGroupDialog";
import { TripLeaderDialog } from "./TripLeaderDialog";
import { TripStudentLeader } from "./TripStudentLeader";

/**
 * M66 Buses & groups section (NEX-832):
 * - Families see ONLY their own child's bus and group labels.
 * - Trip staff and managers see buses, seats, groups, placements, and pending student leader marks.
 */
export function TripGroups({
  trip,
  canViewStaff,
  onNotice,
}: {
  readonly trip: Trip;
  readonly canViewStaff: boolean;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const deviceId = useThisDeviceId();
  const staffName = useStaffName();
  const groups = useTripGroups(trip.id);
  const journey = useTripJourney(trip.id, canViewStaff);
  const placeMutation = useRecordTripPlacement(trip.id);
  const confirmMutation = useConfirmStudentLeaderMark(trip.id);
  const [selectedPerson, setSelectedPerson] = useState("");
  const [selectedBus, setSelectedBus] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  if (groups.isError) return null;
  if (!groups.data) return <TimeQueryState query={groups} />;
  const view = groups.data;

  // Family-only view: own child's bus and group label only (no list, no staff contact).
  if (!canViewStaff) {
    if (view.ownPlacements.length === 0) return null;
    return (
      <section aria-label={t("m66.groups.heading")} className="space-y-2">
        <h4 className="font-medium text-text-primary">{t("m66.groups.heading")}</h4>
        <ul className="space-y-1.5">
          {view.ownPlacements.map((p) => (
            <li
              key={p.learnerId}
              className="flex flex-wrap items-center gap-2 rounded-md border border-border-default p-2 text-body-sm"
            >
              <Badge tone="info">{p.busLabel}</Badge>
              {p.groupLabel && <Badge tone="neutral">{p.groupLabel}</Badge>}
            </li>
          ))}
        </ul>
        {view.ownPlacements.map(
          (p) =>
            p.leaderBusId && (
              <TripStudentLeader
                key={p.leaderBusId}
                tripId={trip.id}
                busId={p.leaderBusId}
                onNotice={onNotice}
              />
            ),
        )}
      </section>
    );
  }

  const tripStaffIds = [trip.leaderStaffProfileId, ...trip.staffStaffProfileIds];
  const staffOptions = tripStaffIds.map((id) => ({ id, label: staffName(id) }));
  const participants: readonly JourneyParticipant[] = journey.data?.participants ?? [];
  const activeBusId = selectedBus || view.buses[0]?.id || "";
  const groupsOnBus = view.groups.filter((g) => g.busId === activeBusId);
  const personKeyVal =
    selectedPerson || (participants[0] ? `${participants[0].kind}:${participants[0].refId}` : "");
  const [personKind, personRefId] = personKeyVal.split(":") as [
    JourneyParticipant["kind"] | undefined,
    string | undefined,
  ];

  async function assignPerson() {
    if (!personKind || !personRefId || !activeBusId) return;
    setError(null);
    const groupId =
      personKind === "learner"
        ? selectedGroup || groupsOnBus[0]?.id || null
        : selectedGroup || null;
    try {
      await placeMutation.mutateAsync({
        tripVersion: view.tripVersion,
        personKind,
        personRefId,
        busId: activeBusId,
        groupId,
      });
      onNotice("m66.groups.placementSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  async function confirmMark(markId: string) {
    if (!deviceId) return;
    setError(null);
    try {
      await confirmMutation.mutateAsync({ markId, deviceId });
      onNotice("m66.groups.leaderConfirmed");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <section aria-label={t("m66.groups.heading")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.groups.heading")}</h4>
        <TripGroupDialog view={view} staffOptions={staffOptions} onNotice={onNotice} />
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {view.buses.length === 0 ? (
        <EmptyState title={t("m66.groups.empty")} />
      ) : (
        <>
          <ul aria-label={t("m66.groups.busesHeading")} className="space-y-2">
            {view.buses.map((bus) => (
              <li
                key={bus.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default p-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-text-primary">{bus.label}</span>
                  <Badge tone="neutral">
                    {t("m66.groups.seatsUsed", { used: bus.usedSeats, seats: bus.seats })}
                  </Badge>
                  {bus.studentLeaderActive && bus.studentLeaderName && (
                    <Badge tone="info">
                      {t("m66.groups.studentLeaderBadge", { name: bus.studentLeaderName })}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 text-text-secondary">
                  {view.groups
                    .filter((g) => g.busId === bus.id)
                    .map((g) => (
                      <Badge key={g.id} tone="neutral">
                        {g.label} · {g.staffName}
                      </Badge>
                    ))}
                  <TripLeaderDialog view={view} bus={bus} onNotice={onNotice} />
                </div>
              </li>
            ))}
          </ul>

          {view.canManage && participants.length > 0 && (
            <div className="grid gap-2 rounded-md border border-border-default p-2.5 sm:grid-cols-4">
              <Select
                label={t("m66.groups.personSelect")}
                options={participants.map((p) => ({
                  value: `${p.kind}:${p.refId}`,
                  label: `${p.name} (${t(`m66.journey.personKind.${p.kind}`)})`,
                }))}
                value={personKeyVal}
                className="min-h-11"
                onChange={(e) => setSelectedPerson(e.target.value)}
              />
              <Select
                label={t("m66.groups.busSelect")}
                options={view.buses.map((b) => ({ value: b.id, label: b.label }))}
                value={activeBusId}
                className="min-h-11"
                onChange={(e) => {
                  setSelectedBus(e.target.value);
                  setSelectedGroup("");
                }}
              />
              <Select
                label={t("m66.groups.groupSelect")}
                options={[
                  ...(personKind === "learner"
                    ? []
                    : [{ value: "", label: t("m66.groups.noGroup") }]),
                  ...groupsOnBus.map((g) => ({ value: g.id, label: g.label })),
                ]}
                value={
                  personKind === "learner"
                    ? selectedGroup || groupsOnBus[0]?.id || ""
                    : selectedGroup
                }
                className="min-h-11"
                onChange={(e) => setSelectedGroup(e.target.value)}
              />
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="min-h-11 w-full"
                  disabled={!online || placeMutation.isPending}
                  onClick={() => void assignPerson()}
                >
                  {t("m66.groups.assignButton")}
                </Button>
              </div>
            </div>
          )}

          {view.pendingLeaderMarks.length > 0 && (
            <div className="space-y-1.5">
              <h5 className="font-medium text-text-primary">{t("m66.groups.pendingHeading")}</h5>
              <ul className="space-y-1.5">
                {view.pendingLeaderMarks.map((m) => (
                  <li
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default px-2.5 py-1.5"
                  >
                    <span>
                      {m.riderName} · {m.busLabel} · {m.checkpointName} (
                      {t(`m66.groups.event.${camel(m.event)}`)})
                    </span>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="min-h-11"
                      disabled={!online || !deviceId || confirmMutation.isPending}
                      onClick={() => void confirmMark(m.id)}
                    >
                      {t("m66.groups.confirmButton")}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
