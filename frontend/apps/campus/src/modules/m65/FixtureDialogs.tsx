import {
  FixtureInputSchema,
  FixturePatchSchema,
  FixtureResultInputSchema,
  OpponentKindSchema,
  type Fixture,
  type House,
  type OpponentKind,
  type SportTeam,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddFixture, useRecordResult, useUpdateFixture } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  localDateTimeToUtc,
  m65ErrorKey,
  serverFieldPaths,
  useM65Permission,
  utcToLocalDateTime,
} from "./actionError";
import { ContributionDialog } from "./ContributionDialog";
import { DialogFooter, FormStatus } from "./TeamsTab";

type HomeAway = "home" | "away" | "neutral";
type EditableStatus = "scheduled" | "postponed" | "cancelled";
type AddField = "teamId" | "houseId" | "opponentName" | "startsAt" | "venue";
const HOME_AWAY: readonly HomeAway[] = ["home", "away", "neutral"];
const EDIT_STATUSES: readonly EditableStatus[] = ["scheduled", "postponed", "cancelled"];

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

function EditFixtureForm({
  fixture,
  onClose,
  onSuccess,
}: {
  readonly fixture: Fixture;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const updateFixture = useUpdateFixture();
  const [startsAt, setStartsAt] = useState(() => utcToLocalDateTime(fixture.startsAt));
  const [venue, setVenue] = useState(fixture.venue);
  const [status, setStatus] = useState<EditableStatus>(
    fixture.status === "postponed" ? "postponed" : "scheduled",
  );
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ startsAt?: MessageKey; venue?: MessageKey }>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const statusOptions = EDIT_STATUSES.map((v) => ({
    value: v,
    label: t(`m65.fixture.status.${camel(v)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const utc = localDateTimeToUtc(startsAt);
    const next: { startsAt?: MessageKey; venue?: MessageKey } = {};
    if (!utc) next.startsAt = "m65.fixture.error.startsAt";
    if (!venue.trim()) next.venue = "m65.fixture.error.venue";
    if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
    if (status === "cancelled" && !confirmCancel) return setConfirmCancel(true);

    const parsed = FixturePatchSchema.safeParse({ startsAt: utc, venue: venue.trim(), status });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setFieldErrors({});
    setSubmitError(null);
    try {
      await updateFixture.mutateAsync({ fixtureId: fixture.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m65ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Input
        type="datetime-local"
        label={t("m65.fixture.field.startsAt")}
        value={startsAt}
        required
        className="min-h-11"
        onChange={(e) => (
          setStartsAt(e.target.value),
          setFieldErrors((p) => ({ ...p, startsAt: undefined }))
        )}
        {...(fieldErrors.startsAt ? { error: t(fieldErrors.startsAt) } : {})}
      />
      <Input
        label={t("m65.fixture.field.venue")}
        value={venue}
        required
        maxLength={100}
        className="min-h-11"
        onChange={(e) => (
          setVenue(e.target.value),
          setFieldErrors((p) => ({ ...p, venue: undefined }))
        )}
        {...(fieldErrors.venue ? { error: t(fieldErrors.venue) } : {})}
      />
      <Select
        label={t("m65.fixture.field.status")}
        options={statusOptions}
        value={status}
        className="min-h-11"
        onChange={(e) => (setStatus(e.target.value as EditableStatus), setConfirmCancel(false))}
      />
      {confirmCancel && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t("m65.fixture.cancelConfirmPrompt")}
        </p>
      )}
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={updateFixture.isPending}
        disabled={!online}
        submitVariant={confirmCancel ? "danger" : "primary"}
        cancelLabel={t("common.cancel")}
        submitLabel={
          updateFixture.isPending
            ? t("m65.action.saving")
            : t(confirmCancel ? "m65.fixture.cancelConfirmButton" : "m65.fixture.save")
        }
        onCancel={onClose}
      />
    </form>
  );
}

function RecordResultForm({
  fixture,
  onClose,
  onSuccess,
}: {
  readonly fixture: Fixture;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const recordResult = useRecordResult();
  const [ourScore, setOurScore] = useState("");
  const [theirScore, setTheirScore] = useState("");
  const [errors, setErrors] = useState<{ ourScore?: MessageKey; theirScore?: MessageKey }>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const parseScore = (s: string) =>
      /^\d+$/.test(s.trim()) ? Number.parseInt(s.trim(), 10) : Number.NaN;
    const ours = parseScore(ourScore);
    const theirs = parseScore(theirScore);
    const next: { ourScore?: MessageKey; theirScore?: MessageKey } = {};
    if (!Number.isInteger(ours) || ours < 0 || ours > 999) next.ourScore = "m65.result.error.score";
    if (!Number.isInteger(theirs) || theirs < 0 || theirs > 999)
      next.theirScore = "m65.result.error.score";
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const parsed = FixtureResultInputSchema.safeParse({ ourScore: ours, theirScore: theirs });
    if (!parsed.success) return setSubmitError("m65.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await recordResult.mutateAsync({ fixtureId: fixture.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m65ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="number"
          min={0}
          max={999}
          label={t("m65.result.ourScore")}
          value={ourScore}
          required
          className="min-h-11"
          onChange={(e) => (
            setOurScore(e.target.value),
            setErrors((p) => ({ ...p, ourScore: undefined }))
          )}
          {...(errors.ourScore ? { error: t(errors.ourScore) } : {})}
        />
        <Input
          type="number"
          min={0}
          max={999}
          label={t("m65.result.theirScore")}
          value={theirScore}
          required
          className="min-h-11"
          onChange={(e) => (
            setTheirScore(e.target.value),
            setErrors((p) => ({ ...p, theirScore: undefined }))
          )}
          {...(errors.theirScore ? { error: t(errors.theirScore) } : {})}
        />
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={recordResult.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={recordResult.isPending ? t("m65.action.saving") : t("m65.result.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Per-fixture write controls (`m65.sports.manage`): Edit on scheduled/postponed, Record result on scheduled, Add contribution on played. */
export function FixtureActions({
  fixture,
  teams,
  onNotice,
}: {
  readonly fixture: Fixture;
  readonly teams: readonly SportTeam[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM65Permission("m65.sports.manage");
  const [editOpen, setEditOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  if (!canManage) return null;

  const canEdit = fixture.status === "scheduled" || fixture.status === "postponed";
  const team = teams.find((x) => x.id === fixture.teamId);

  return (
    <>
      {canEdit && (
        <Modal
          open={editOpen}
          onOpenChange={setEditOpen}
          trigger={
            <Button variant="secondary" size="sm" className="min-h-11" disabled={!online}>
              {t("m65.fixture.edit.open")}
            </Button>
          }
          title={t("m65.fixture.edit.title")}
          description={t("m65.fixture.edit.description")}
        >
          {editOpen && (
            <EditFixtureForm
              fixture={fixture}
              onClose={() => setEditOpen(false)}
              onSuccess={() => onNotice("m65.fixture.updated")}
            />
          )}
        </Modal>
      )}
      {fixture.status === "scheduled" && (
        <Modal
          open={resultOpen}
          onOpenChange={setResultOpen}
          trigger={
            <Button variant="primary" size="sm" className="min-h-11" disabled={!online}>
              {t("m65.result.open")}
            </Button>
          }
          title={t("m65.result.title")}
          description={t("m65.result.description")}
        >
          {resultOpen && (
            <RecordResultForm
              fixture={fixture}
              onClose={() => setResultOpen(false)}
              onSuccess={() => onNotice("m65.result.saved")}
            />
          )}
        </Modal>
      )}
      {fixture.status === "played" && (
        <ContributionDialog fixture={fixture} team={team} onNotice={onNotice} />
      )}
    </>
  );
}
