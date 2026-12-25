import type { JourneyParticipant, RoomChangeReason, Trip } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useRecordRoomPlacement, useTripJourney, useTripStays } from "@nexus/services";
import { Badge, Button, EmptyState, Paper, printPaper, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PaperTables, type PaperTable } from "../../app/PaperTables";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { m66ErrorKey } from "./actionError";
import { NightCheck } from "./NightCheck";
import { TripRoomDialog } from "./TripRoomDialog";

/**
 * M66 Overnight stays section (NEX-833): rooms per stay place, append-only room assignments,
 * night duty gaps, room-by-room night & morning checks, and printed backup room list (names & rooms only).
 */
export function TripStays({
  trip,
  onNotice,
}: {
  readonly trip: Trip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale, tenantName, logoUrl } = useRuntime();
  const staffName = useStaffName();
  const stays = useTripStays(trip.id);
  const journey = useTripJourney(trip.id);
  const placeMutation = useRecordRoomPlacement(trip.id);
  const printRef = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(false);
  const [selectedNight, setSelectedNight] = useState("");
  const [selectedPerson, setSelectedPerson] = useState("");
  const [selectedRoom, setSelectedRoom] = useState("");
  const [changeReason, setChangeReason] = useState<RoomChangeReason | "">("");
  const [error, setError] = useState<MessageKey | null>(null);

  if (stays.isError) return null;
  if (!stays.data) return <TimeQueryState query={stays} />;
  const view = stays.data;
  const activeNight = view.nights.find((n) => n.night === selectedNight) ?? view.nights[0];
  if (!activeNight) return null;

  const nightLabel = (night: string) =>
    formatDate(night, { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale });
  const staffOptions = [trip.leaderStaffProfileId, ...trip.staffStaffProfileIds].map((id) => ({
    id,
    label: staffName(id),
  }));
  const participants: readonly JourneyParticipant[] = journey.data?.participants ?? [];
  const personVal =
    selectedPerson || (participants[0] ? `${participants[0].kind}:${participants[0].refId}` : "");
  const [personKind, personRefId] = personVal.split(":") as [
    JourneyParticipant["kind"] | undefined,
    string | undefined,
  ];
  const matchingRooms = view.rooms.filter((r) =>
    personKind === "learner" ? r.occupantKind === "learner" : r.occupantKind === "staff",
  );
  const activeRoomId = matchingRooms.some((r) => r.id === selectedRoom)
    ? selectedRoom
    : (matchingRooms[0]?.id ?? "");

  async function assignRoom() {
    if (!personKind || !personRefId || !activeRoomId) return;
    setError(null);
    try {
      await placeMutation.mutateAsync({
        tripVersion: view.tripVersion,
        personKind,
        personRefId,
        roomId: activeRoomId,
        fromNight: activeNight!.night,
        changeReason: changeReason || null,
      });
      onNotice("m66.stays.placementSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  async function handlePrint() {
    if (!printRef.current) return;
    setError(null);
    flushSync(() => setPrinting(true));
    try {
      await printPaper(printRef.current);
    } catch (err) {
      setError(m66ErrorKey(err));
    } finally {
      setPrinting(false);
    }
  }

  const printTables: PaperTable[] = [
    {
      head: [t("m66.stays.stayPlace"), t("m66.stays.roomLabel"), t("m66.stays.printPerson")],
      rows: [
        ...activeNight.rooms.flatMap((r) =>
          r.occupants.length > 0
            ? r.occupants.map((o) => [r.stayPlace, r.label, o.name])
            : [[r.stayPlace, r.label, "—"]],
        ),
        // A learner without a room must not be missing from the paper backup.
        ...activeNight.unassignedLearners.map((l) => ["—", t("m66.stays.noRoom"), l.name]),
      ],
    },
  ];

  return (
    <section aria-label={t("m66.stays.heading")} className="space-y-3" ref={printRef}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium text-text-primary">{t("m66.stays.heading")}</h4>
          {view.nightsWithoutDuty.length > 0 && (
            <Badge tone="warning">
              {t("m66.stays.gaps.noDuty", { count: view.nightsWithoutDuty.length })}
            </Badge>
          )}
          {activeNight.unassignedLearners.length > 0 && (
            <Badge tone="warning">
              {t("m66.stays.gaps.unassigned", { count: activeNight.unassignedLearners.length })}
            </Badge>
          )}
          {view.uncheckedCount > 0 && (
            <Badge tone="neutral">
              {t("m66.stays.gaps.unchecked", { count: view.uncheckedCount })}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TripRoomDialog view={view} staffOptions={staffOptions} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={() => void handlePrint()}
          >
            {t("m66.stays.printButton")}
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Select
          label={t("m66.stays.nightSelect")}
          value={activeNight.night}
          onChange={(e) => setSelectedNight(e.target.value)}
          options={view.nights.map((n) => ({ value: n.night, label: nightLabel(n.night) }))}
        />
        <div className="flex flex-wrap items-center gap-1.5 text-body-sm">
          <span className="text-text-secondary">{t("m66.stays.nightDuty")}:</span>
          {activeNight.dutyStaff.length === 0 ? (
            <Badge tone="warning">{t("m66.stays.noDuty")}</Badge>
          ) : (
            activeNight.dutyStaff.map((s) => (
              <Badge key={s.staffProfileId} tone="info">
                {s.name}
              </Badge>
            ))
          )}
        </div>
      </div>

      {activeNight.rooms.length === 0 ? (
        <EmptyState title={t("m66.stays.emptyRooms")} />
      ) : (
        <ul aria-label={t("m66.stays.heading")} className="grid gap-2 sm:grid-cols-2">
          {activeNight.rooms.map((room) => (
            <li
              key={room.roomId}
              className="space-y-1.5 rounded-md border border-border-default p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-text-primary">
                  {room.stayPlace} · {room.label}
                </span>
                <Badge tone="neutral">
                  {t("m66.stays.roomOccupancy", {
                    used: room.occupants.length,
                    beds: room.beds,
                  })}
                </Badge>
              </div>
              <ul className="space-y-0.5 text-body-sm text-text-secondary">
                {room.occupants.map((o) => (
                  <li key={`${o.personKind}:${o.personRefId}`}>{o.name}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {view.canManage && view.rooms.length > 0 && participants.length > 0 && (
        <div className="space-y-2 rounded-md border border-border-default p-3">
          <p className="font-medium text-text-primary">{t("m66.stays.assignHeading")}</p>
          <div className="grid items-end gap-2 sm:grid-cols-4">
            <Select
              label={t("m66.stays.person")}
              value={personVal}
              onChange={(e) => setSelectedPerson(e.target.value)}
              options={participants.map((p) => ({ value: `${p.kind}:${p.refId}`, label: p.name }))}
            />
            <Select
              label={t("m66.stays.roomLabel")}
              value={activeRoomId}
              onChange={(e) => setSelectedRoom(e.target.value)}
              options={matchingRooms.map((r) => ({
                value: r.id,
                label: `${r.stayPlace} · ${r.label}`,
              }))}
            />
            <Select
              label={t("m66.stays.changeReason")}
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value as RoomChangeReason | "")}
              options={[
                { value: "", label: t("m66.stays.changeReason") },
                ...view.changeReasons.map((reason) => ({
                  value: reason,
                  label: t(`m66.stays.reason.${camel(reason)}`),
                })),
              ]}
            />
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              disabled={!online || !activeRoomId || placeMutation.isPending}
              onClick={() => void assignRoom()}
            >
              {t("m66.stays.assignButton")}
            </Button>
          </div>
        </div>
      )}

      <NightCheck tripId={trip.id} night={activeNight} onNotice={onNotice} />

      {printing && (
        <Paper printOnly format="a4" heading={tenantName} logoUrl={logoUrl} locale={locale}>
          <h1 className="text-page-title">
            {t("m66.stays.printTitle", { night: nightLabel(activeNight.night) })}
          </h1>
          <PaperTables tables={printTables} />
        </Paper>
      )}
    </section>
  );
}
