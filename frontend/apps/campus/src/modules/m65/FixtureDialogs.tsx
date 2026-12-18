import {
  FixtureInputSchema,
  OpponentKindSchema,
  type House,
  type OpponentKind,
  type SportTeam,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddFixture } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { localDateTimeToUtc, m65ErrorKey, serverFieldPaths, useM65Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./TeamsTab";

type HomeAway = "home" | "away" | "neutral";
type AddField = "teamId" | "houseId" | "opponentName" | "startsAt" | "venue";
const HOME_AWAY: readonly HomeAway[] = ["home", "away", "neutral"];

function AddFixtureForm({
  teams,
  houses,
  onClose,
  onSuccess,
}: {
  readonly teams: readonly SportTeam[];
  readonly houses: readonly House[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const addFixture = useAddFixture();
  const activeTeams = useMemo(
    () => [...teams].filter((x) => x.active).sort((a, b) => a.name.localeCompare(b.name)),
    [teams],
  );
  const teamOptions = activeTeams.map((x) => ({ value: x.id, label: x.name }));
  const houseOptions = houses.map((h) => ({ value: h.id, label: h.name }));
  const kindOptions = OpponentKindSchema.options.map((v) => ({
    value: v,
    label: t(`m65.fixture.opponentKind.${camel(v)}`),
  }));
  const homeAwayOptions = HOME_AWAY.map((v) => ({
    value: v,
    label: t(`m65.fixture.homeAway.${camel(v)}`),
  }));

  const [teamId, setTeamId] = useState("");
  const [opponentKind, setOpponentKind] = useState<OpponentKind>("school");
  const [houseId, setHouseId] = useState("");
  const [opponentName, setOpponentName] = useState("");
  const [startsAt, setStartsAt] = useState("2026-12-20T15:00");
  const [venue, setVenue] = useState("");
  const [homeAway, setHomeAway] = useState<HomeAway>("home");
  const [errors, setErrors] = useState<Partial<Record<AddField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveTeamId = teamId || activeTeams[0]?.id || "";
  const effectiveHouseId = houseId || houses[0]?.id || "";
  const clear = (f: AddField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const next: Partial<Record<AddField, MessageKey>> = {};
    if (!effectiveTeamId) next.teamId = "m65.fixture.error.team";
    if (opponentKind === "house" && !effectiveHouseId) next.houseId = "m65.fixture.error.house";
    if (!opponentName.trim()) next.opponentName = "m65.fixture.error.opponentName";
    const utc = localDateTimeToUtc(startsAt);
    if (!utc) next.startsAt = "m65.fixture.error.startsAt";
    if (!venue.trim()) next.venue = "m65.fixture.error.venue";
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = FixtureInputSchema.safeParse({
      teamId: effectiveTeamId,
      opponentKind,
      opponentName: opponentName.trim(),
      houseId: opponentKind === "house" ? effectiveHouseId : null,
      startsAt: utc,
      venue: venue.trim(),
      homeAway,
      eventId: null,
    });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addFixture.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const mapped: Partial<Record<AddField, MessageKey>> = {};
      if (paths.has("opponentName")) mapped.opponentName = "m65.fixture.error.opponentName";
      if (paths.has("startsAt")) mapped.startsAt = "m65.fixture.error.startsAt";
      if (paths.has("venue")) mapped.venue = "m65.fixture.error.venue";
      if (paths.has("houseId")) mapped.houseId = "m65.fixture.error.house";
      if (Object.keys(mapped).length > 0) return (setErrors(mapped), setSubmitError(null));
      setSubmitError(m65ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m65.fixture.field.team")}
        options={teamOptions}
        value={effectiveTeamId}
        required
        className="min-h-11"
        onChange={(e) => (setTeamId(e.target.value), clear("teamId"))}
        {...(errors.teamId ? { error: t(errors.teamId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m65.fixture.field.opponentKind")}
          options={kindOptions}
          value={opponentKind}
          className="min-h-11"
          onChange={(e) => {
            const k = e.target.value as OpponentKind;
            setOpponentKind(k);
            if (k === "house" && !opponentName.trim() && houses[0]) setOpponentName(houses[0].name);
            clear("houseId");
          }}
        />
        <Select
          label={t("m65.fixture.field.homeAway")}
          options={homeAwayOptions}
          value={homeAway}
          className="min-h-11"
          onChange={(e) => setHomeAway(e.target.value as HomeAway)}
        />
      </div>
      {opponentKind === "house" && (
        <Select
          label={t("m65.fixture.field.house")}
          options={houseOptions}
          value={effectiveHouseId}
          required
          className="min-h-11"
          onChange={(e) => {
            setHouseId(e.target.value);
            const h = houses.find((x) => x.id === e.target.value);
            if (h) setOpponentName(h.name);
            clear("houseId");
          }}
          {...(errors.houseId ? { error: t(errors.houseId) } : {})}
        />
      )}
      <Input
        label={t("m65.fixture.field.opponentName")}
        value={opponentName}
        required
        maxLength={120}
        className="min-h-11"
        onChange={(e) => (setOpponentName(e.target.value), clear("opponentName"))}
        {...(errors.opponentName ? { error: t(errors.opponentName) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m65.fixture.field.startsAt")}
          value={startsAt}
          required
          className="min-h-11"
          onChange={(e) => (setStartsAt(e.target.value), clear("startsAt"))}
          {...(errors.startsAt ? { error: t(errors.startsAt) } : {})}
        />
        <Input
          label={t("m65.fixture.field.venue")}
          value={venue}
          required
          maxLength={100}
          className="min-h-11"
          onChange={(e) => (setVenue(e.target.value), clear("venue"))}
          {...(errors.venue ? { error: t(errors.venue) } : {})}
        />
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addFixture.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={addFixture.isPending ? t("m65.action.saving") : t("m65.fixture.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to schedule a new sports fixture (`m65.sports.manage`). */
export function AddFixtureDialog({
  teams,
  houses,
  onNotice,
}: {
  readonly teams: readonly SportTeam[];
  readonly houses: readonly House[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM65Permission("m65.sports.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11" disabled={!online}>
          {t("m65.fixture.add.open")}
        </Button>
      }
      title={t("m65.fixture.add.title")}
      description={t("m65.fixture.add.description")}
    >
      {open && (
        <AddFixtureForm
          teams={teams}
          houses={houses}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m65.fixture.added")}
        />
      )}
    </Modal>
  );
}
