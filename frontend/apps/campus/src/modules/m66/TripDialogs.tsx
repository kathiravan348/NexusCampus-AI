import {
  TripCreateInputSchema,
  TripInputSchema,
  type Trip,
  type TripVersion,
} from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useAddTripVersion,
  useCreateTrip,
  useLearners,
  usePeople,
  useTenant,
  useUpdateTrip,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import {
  initialVersion,
  m66ErrorKey,
  serverFieldPaths,
  useM66Permission,
  validateVersion,
  type VerField,
  type VersionDraft,
} from "./actionError";
import { RiskFooter as Footer } from "./RiskDialogs";

export type StaffOption = { readonly id: string; readonly label: string };
type TripField = "campusId" | "title" | "leaderStaffProfileId" | "learnerIds";

function CheckGroup(props: {
  readonly legend: string;
  readonly options: readonly StaffOption[];
  readonly selected: readonly string[];
  readonly onToggle: (id: string) => void;
  readonly error?: string;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-body-sm font-medium text-text-primary">{props.legend}</legend>
      <div className="flex flex-wrap gap-3">
        {props.options.map((o) => (
          <label
            key={o.id}
            className="flex min-h-11 items-center gap-2 text-body-sm text-text-primary"
          >
            <input
              type="checkbox"
              checked={props.selected.includes(o.id)}
              onChange={() => props.onToggle(o.id)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {props.error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {props.error}
        </p>
      )}
    </fieldset>
  );
}

function VersionFields({
  value: v,
  onChange,
  errors: err,
  requireSummary,
}: {
  readonly value: VersionDraft;
  readonly onChange: (next: VersionDraft) => void;
  readonly errors: Partial<Record<VerField, MessageKey>>;
  readonly requireSummary: boolean;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const costNum = Number(v.costMinor);
  const cur = v.currency.trim().toUpperCase();
  const preview =
    Number.isInteger(costNum) && costNum >= 0 && /^[A-Z]{3}$/.test(cur)
      ? costNum === 0
        ? t("m66.version.free")
        : formatMoney(costNum, cur, safeLocale)
      : null;
  const set = (k: keyof VersionDraft) => (e: { target: { value: string } }) =>
    onChange({ ...v, [k]: k === "currency" ? e.target.value.toUpperCase() : e.target.value });
  const ep = (k?: MessageKey) => (k ? { error: t(k) } : {});

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m66.version.form.departsAt")}
          value={v.departsAt}
          required
          className="min-h-11"
          onChange={set("departsAt")}
          {...ep(err.departsAt)}
        />
        <Input
          type="datetime-local"
          label={t("m66.version.form.returnsAt")}
          value={v.returnsAt}
          required
          className="min-h-11"
          onChange={set("returnsAt")}
          {...ep(err.returnsAt)}
        />
      </div>
      <Input
        label={t("m66.version.form.destination")}
        value={v.destination}
        required
        className="min-h-11"
        onChange={set("destination")}
        {...ep(err.destination)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Input
            type="number"
            min={0}
            step={1}
            label={t("m66.version.form.costMinor")}
            value={v.costMinor}
            required
            className="min-h-11"
            onChange={set("costMinor")}
            {...ep(err.costPerLearner)}
          />
          {preview && (
            <p className="text-body-sm text-text-secondary">
              {t("m66.version.form.costPreview", { amount: preview })}
            </p>
          )}
        </div>
        <Input
          label={t("m66.version.form.currency")}
          value={v.currency}
          required
          className="min-h-11"
          onChange={set("currency")}
          {...ep(err.currency)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          type="datetime-local"
          label={t("m66.version.form.stopTime")}
          value={v.stopAt}
          required
          className="min-h-11"
          onChange={set("stopAt")}
        />
        <Input
          label={t("m66.version.form.stopPlace")}
          value={v.stopPlace}
          required
          className="min-h-11"
          onChange={set("stopPlace")}
        />
        <Input
          label={t("m66.version.form.stopActivity")}
          value={v.stopActivity}
          required
          className="min-h-11"
          onChange={set("stopActivity")}
        />
      </div>
      {err.itinerary && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(err.itinerary)}
        </p>
      )}
      {requireSummary && (
        <Input
          label={t("m66.version.form.changeSummary")}
          value={v.changeSummary}
          required
          className="min-h-11"
          onChange={set("changeSummary")}
          {...ep(err.changeSummary)}
        />
      )}
    </div>
  );
}

function TripForm({
  trip,
  staffOptions,
  onClose,
  onSuccess,
}: {
  readonly trip?: Trip;
  readonly staffOptions: readonly StaffOption[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const learners = useLearners();
  const people = usePeople();
  const createTrip = useCreateTrip();
  const updateTrip = useUpdateTrip();
  const pending = createTrip.isPending || updateTrip.isPending;

  const campuses = useMemo(() => tenant.data?.campuses ?? [], [tenant.data]);
  const learnerOptions = useMemo(() => {
    const names = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      id: l.id,
      label: names.get(l.personId) ?? t("m61.patient.learner"),
    }));
  }, [learners.data, people.data, t]);

  const [campusId, setCampusId] = useState(trip?.campusId ?? "");
  const [title, setTitle] = useState(trip?.title ?? "");
  const [leaderId, setLeaderId] = useState(trip?.leaderStaffProfileId ?? "");
  const [staffIds, setStaffIds] = useState<readonly string[]>(trip?.staffStaffProfileIds ?? []);
  const [selected, setSelected] = useState<readonly string[]>(trip?.learnerIds ?? []);
  const [version, setVersion] = useState<VersionDraft>(() => initialVersion(undefined, "GBP"));
  const [tripErr, setTripErr] = useState<Partial<Record<TripField, MessageKey>>>({});
  const [verErr, setVerErr] = useState<Partial<Record<VerField, MessageKey>>>({});
  const [submitErr, setSubmitErr] = useState<MessageKey | null>(null);

  const effCampus = campusId || campuses[0]?.id || "";
  const effLeader = leaderId || staffOptions[0]?.id || "";
  const effLearners =
    selected.length > 0 ? selected : !trip && learnerOptions[0] ? [learnerOptions[0].id] : [];
  const otherStaff = staffOptions.filter((s) => s.id !== effLeader);
  const toggle = (list: readonly string[], id: string, set: (v: readonly string[]) => void) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const ep = (k?: MessageKey) => (k ? { error: t(k) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitErr("m66.action.offline");
    const tErr: Partial<Record<TripField, MessageKey>> = {};
    if (!effCampus) tErr.campusId = "m66.trip.form.campusRequired";
    if (!title.trim()) tErr.title = "m66.trip.form.titleRequired";
    if (!effLeader) tErr.leaderStaffProfileId = "m66.trip.form.leaderRequired";
    if (effLearners.length === 0) tErr.learnerIds = "m66.trip.form.learnersRequired";
    const vCheck = trip ? null : validateVersion(version, false);
    if (Object.keys(tErr).length > 0 || (vCheck && !vCheck.ok)) {
      return (
        setTripErr(tErr),
        setVerErr(vCheck && !vCheck.ok ? vCheck.errors : {}),
        setSubmitErr(null)
      );
    }
    const tripData = {
      campusId: effCampus,
      title: title.trim(),
      leaderStaffProfileId: effLeader,
      staffStaffProfileIds: staffIds.filter((id) => id !== effLeader),
      learnerIds: [...effLearners],
    };
    setTripErr({});
    setVerErr({});
    setSubmitErr(null);
    try {
      if (trip) {
        const parsed = TripInputSchema.safeParse(tripData);
        if (!parsed.success) return setSubmitErr("m66.action.invalid");
        await updateTrip.mutateAsync({ tripId: trip.id, input: parsed.data });
        onClose();
        onSuccess("m66.trip.updated");
      } else if (vCheck?.ok) {
        const parsed = TripCreateInputSchema.safeParse({ trip: tripData, version: vCheck.data });
        if (!parsed.success) return setSubmitErr("m66.action.invalid");
        await createTrip.mutateAsync(parsed.data);
        onClose();
        onSuccess("m66.trip.created");
      }
    } catch (err) {
      if (serverFieldPaths(err).has("title")) setTripErr({ title: "m66.trip.form.titleRequired" });
      else setSubmitErr(m66ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m66.trip.form.campus")}
        options={campuses.map((c) => ({ value: c.id, label: c.name }))}
        value={effCampus}
        required
        className="min-h-11"
        onChange={(e) => setCampusId(e.target.value)}
        {...ep(tripErr.campusId)}
      />
      <Input
        label={t("m66.trip.form.title")}
        value={title}
        required
        className="min-h-11"
        onChange={(e) => setTitle(e.target.value)}
        {...ep(tripErr.title)}
      />
      <Select
        label={t("m66.trip.form.leader")}
        options={staffOptions.map((s) => ({ value: s.id, label: s.label }))}
        value={effLeader}
        required
        className="min-h-11"
        onChange={(e) => setLeaderId(e.target.value)}
        {...ep(tripErr.leaderStaffProfileId)}
      />
      {otherStaff.length > 0 && (
        <CheckGroup
          legend={t("m66.trip.form.staff")}
          options={otherStaff}
          selected={staffIds}
          onToggle={(id) => toggle(staffIds, id, setStaffIds)}
        />
      )}
      <CheckGroup
        legend={t("m66.trip.form.learners")}
        options={learnerOptions}
        selected={effLearners}
        onToggle={(id) => toggle(effLearners, id, setSelected)}
        {...ep(tripErr.learnerIds)}
      />
      {!trip && (
        <VersionFields
          value={version}
          onChange={setVersion}
          errors={verErr}
          requireSummary={false}
        />
      )}
      {submitErr && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitErr)}
        </p>
      )}
      <Footer online={online} pending={pending} submitKey="m66.trip.form.save" onClose={onClose} />
    </form>
  );
}

/** Online-only Plan trip / Edit trip dialog (`m66.trips.manage`). */
export function TripDialog(props: {
  readonly trip?: Trip;
  readonly staffOptions: readonly StaffOption[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const { trip, staffOptions, onNotice } = props;
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const [open, setOpen] = useState(false);
  if (!canManage || (trip && trip.status !== "planning" && trip.status !== "open_for_consent"))
    return null;
  const trigger = (
    <Button
      type="button"
      variant={trip ? "secondary" : "primary"}
      size={trip ? "sm" : "md"}
      className="min-h-11"
      disabled={!online}
    >
      {t(trip ? "m66.action.edit" : "m66.trip.plan")}
    </Button>
  );
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={t(trip ? "m66.trip.editTitle" : "m66.trip.planTitle")}
    >
      {open && (
        <TripForm
          {...(trip ? { trip } : {})}
          staffOptions={staffOptions}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}

/** Online-only New trip version dialog (`m66.trips.manage`, requires changeSummary). */
export function NewVersionDialog(props: {
  readonly trip: Trip;
  readonly currentVersion?: TripVersion;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const { trip, currentVersion, onNotice } = props;
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const addVersion = useAddTripVersion();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<VersionDraft>(() => initialVersion(currentVersion));
  const [errors, setErrors] = useState<Partial<Record<VerField, MessageKey>>>({});
  const [submitErr, setSubmitErr] = useState<MessageKey | null>(null);
  if (
    !canManage ||
    trip.status === "running" ||
    trip.status === "completed" ||
    trip.status === "cancelled"
  )
    return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitErr("m66.action.offline");
    const check = validateVersion(draft, true);
    if (!check.ok)
      return (
        setErrors(check.errors),
        setSubmitErr(Object.keys(check.errors).length === 0 ? "m66.action.invalid" : null)
      );
    setErrors({});
    setSubmitErr(null);
    try {
      await addVersion.mutateAsync({ tripId: trip.id, input: check.data });
      setOpen(false);
      onNotice("m66.version.added");
    } catch (err) {
      if (serverFieldPaths(err).has("changeSummary"))
        setErrors({ changeSummary: "m66.version.form.changeSummaryRequired" });
      else setSubmitErr(m66ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (
        next && (setDraft(initialVersion(currentVersion)), setErrors({}), setSubmitErr(null)),
        setOpen(next)
      )}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.version.add")}
        </Button>
      }
      title={t("m66.version.addTitle")}
    >
      {open && (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <VersionFields value={draft} onChange={setDraft} errors={errors} requireSummary />
          {submitErr && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(submitErr)}
            </p>
          )}
          <Footer
            online={online}
            pending={addVersion.isPending}
            submitKey="m66.version.form.save"
            onClose={() => setOpen(false)}
          />
        </form>
      )}
    </Modal>
  );
}
