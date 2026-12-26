import {
  TripCreateInputSchema,
  TripInputSchema,
  type LinkedTripOccasionKind,
  type Trip,
  type TripOccasionKind,
  type TripOccasionPrefill,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateTrip, useLearners, usePeople, useTenant, useUpdateTrip } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import {
  initialVersion,
  isoToLocalInput,
  m66ErrorKey,
  serverFieldPaths,
  useM66Permission,
  validateVersion,
  type VerField,
  type VersionDraft,
} from "./actionError";
import { isLinkedOccasion, OccasionPicker } from "./OccasionPicker";
import { RiskFooter as Footer } from "./RiskDialogs";
import { VersionFields } from "./VersionDialogs";

export type StaffOption = { readonly id: string; readonly label: string };
type TripField = "campusId" | "title" | "leaderStaffProfileId" | "learnerIds" | "sourceRefId";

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

function TripForm({
  trip,
  initialOccasion,
  staffOptions,
  onClose,
  onSuccess,
}: {
  readonly trip?: Trip;
  readonly initialOccasion?: { readonly kind: LinkedTripOccasionKind; readonly sourceId: string };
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
  const [occasionKind, setOccasionKind] = useState<TripOccasionKind>(
    trip?.occasionKind ?? initialOccasion?.kind ?? "trip",
  );
  const [sourceRefId, setSourceRefId] = useState<string>(
    trip?.sourceRefId ?? initialOccasion?.sourceId ?? "",
  );
  const [version, setVersion] = useState<VersionDraft>(() => initialVersion(undefined, "GBP"));
  const [tripErr, setTripErr] = useState<Partial<Record<TripField, MessageKey>>>({});
  const [verErr, setVerErr] = useState<Partial<Record<VerField, MessageKey>>>({});
  const [submitErr, setSubmitErr] = useState<MessageKey | null>(null);

  const handleApplyPrefill = useCallback((prefill: TripOccasionPrefill) => {
    if (prefill.campusId) setCampusId(prefill.campusId);
    setTitle(prefill.suggestedTitle);
    // An empty list stays empty, so the form asks for learners instead of guessing one.
    setSelected(prefill.learnerIds);
    setVersion((prev) => ({
      ...prev,
      departsAt: isoToLocalInput(prefill.suggestedDepartsAt),
      returnsAt: isoToLocalInput(prefill.suggestedReturnsAt),
      destination: prefill.suggestedDestination,
      stopAt: isoToLocalInput(prefill.suggestedDepartsAt),
      stopPlace: prefill.suggestedDestination.slice(0, 100),
      stopActivity: prefill.suggestedTitle.slice(0, 200),
    }));
  }, []);

  const effCampus = campusId || campuses[0]?.id || "";
  const effLeader = leaderId || staffOptions[0]?.id || "";
  const effLearners =
    selected.length > 0
      ? selected
      : !trip && occasionKind === "trip" && learnerOptions[0]
        ? [learnerOptions[0].id]
        : [];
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
    if (isLinkedOccasion(occasionKind) && !sourceRefId) {
      tErr.sourceRefId = "m66.occasion.sourceRequired";
    }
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
      occasionKind,
      sourceRefId: isLinkedOccasion(occasionKind) ? sourceRefId : null,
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
      <OccasionPicker
        occasionKind={occasionKind}
        sourceRefId={sourceRefId}
        savedLink={trip ? `${trip.occasionKind}:${trip.sourceRefId}` : ""}
        onOccasionChange={setOccasionKind}
        onSourceChange={setSourceRefId}
        onApplyPrefill={handleApplyPrefill}
        {...ep(tripErr.sourceRefId)}
      />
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
  readonly initialOccasion?: { readonly kind: LinkedTripOccasionKind; readonly sourceId: string };
  readonly defaultOpen?: boolean;
  readonly onCloseInitial?: () => void;
  readonly staffOptions: readonly StaffOption[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const {
    trip,
    initialOccasion,
    defaultOpen = false,
    onCloseInitial,
    staffOptions,
    onNotice,
  } = props;
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const [open, setOpen] = useState(defaultOpen);
  if (!canManage || (trip && trip.status !== "planning" && trip.status !== "open_for_consent"))
    return null;
  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next && onCloseInitial) onCloseInitial();
  }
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
      onOpenChange={handleOpenChange}
      trigger={trigger}
      title={t(trip ? "m66.trip.editTitle" : "m66.trip.planTitle")}
    >
      {open && (
        <TripForm
          {...(trip ? { trip } : {})}
          {...(initialOccasion ? { initialOccasion } : {})}
          staffOptions={staffOptions}
          onClose={() => handleOpenChange(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
