import {
  CampusEventInputSchema,
  CampusEventKindSchema,
  EventAudienceSchema,
  type CampusEvent,
  type CampusEventKind,
  type CampusEventStatus,
  type EventAudience,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateEvent, useLocaleSettings, useTenant, useUpdateEvent } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  isConflictError,
  m64ErrorKey,
  minorToMajorInput,
  parseMajorUnits,
  serverFieldPaths,
  useM64Permission,
} from "./actionError";

type FieldName = "title" | "venue" | "endsAt" | "audiences" | "capacity" | "ticketPrice";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  title: "m64.event.form.titleRequired",
  venue: "m64.event.form.venueRequired",
  endsAt: "m64.event.form.endsAtInvalid",
  audiences: "m64.event.form.audiencesRequired",
  capacity: "m64.event.form.capacityInvalid",
  ticketPrice: "m64.event.form.ticketPriceInvalid",
};

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultRange(): readonly [string, string] {
  const start = new Date(Date.now() + 86_400_000);
  start.setMinutes(0, 0, 0);
  return [
    toLocalInput(start.toISOString()),
    toLocalInput(new Date(start.getTime() + 7_200_000).toISOString()),
  ];
}

function mapIssues(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths)
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  return next;
}

function EventForm({
  event,
  onClose,
  onSuccess,
}: {
  readonly event?: CampusEvent;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const settings = useLocaleSettings();
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const pending = createEvent.isPending || updateEvent.isPending;

  const isEdit = event !== undefined;
  const currency = event?.currency ?? settings.data?.currency ?? "USD";
  const [defStart, defEnd] = useMemo(() => defaultRange(), []);

  const [title, setTitle] = useState(event?.title ?? "");
  const [kind, setKind] = useState<CampusEventKind>(event?.kind ?? "academic");
  const [campusId, setCampusId] = useState(event?.campusId ?? "");
  const [startsAt, setStartsAt] = useState(event ? toLocalInput(event.startsAt) : defStart);
  const [endsAt, setEndsAt] = useState(event ? toLocalInput(event.endsAt) : defEnd);
  const [venue, setVenue] = useState(event?.venue ?? "");
  const [audiences, setAudiences] = useState<readonly EventAudience[]>(
    event?.audiences ?? ["learners", "guardians", "staff"],
  );
  const [capacityText, setCapacityText] = useState(
    event?.capacity != null ? String(event.capacity) : "",
  );
  const [priceText, setPriceText] = useState(
    event?.ticketPrice != null && event.currency !== null
      ? minorToMajorInput(event.ticketPrice, event.currency)
      : "",
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const kindOptions = CampusEventKindSchema.options.map((value) => ({
    value,
    label: t(`m64.event.kind.${camel(value)}`),
  }));
  const campusOptions = [
    { value: "", label: t("m64.event.form.allCampuses") },
    ...(tenant.data?.campuses ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const clear = (field: FieldName) => (
    setFieldErrors((prev) => ({ ...prev, [field]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");
    const errors: FieldErrors = {};
    if (!title.trim()) errors.title = "m64.event.form.titleRequired";
    if (!venue.trim()) errors.venue = "m64.event.form.venueRequired";
    if (audiences.length === 0) errors.audiences = "m64.event.form.audiencesRequired";
    const startMs = Date.parse(startsAt);
    const endMs = Date.parse(endsAt);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs)
      errors.endsAt = "m64.event.form.endsAtInvalid";
    const capTrim = capacityText.trim();
    const capacity = capTrim === "" ? null : /^\d+$/.test(capTrim) ? Number(capTrim) : NaN;
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100_000))
      errors.capacity = "m64.event.form.capacityInvalid";
    const priceTrim = priceText.trim();
    const ticketPrice = priceTrim === "" ? null : parseMajorUnits(priceTrim, currency);
    if (priceTrim !== "" && (ticketPrice === null || ticketPrice < 0))
      errors.ticketPrice = "m64.event.form.ticketPriceInvalid";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = CampusEventInputSchema.safeParse({
      campusId: campusId === "" ? null : campusId,
      title: title.trim(),
      kind,
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
      venue: venue.trim(),
      audiences: [...audiences],
      capacity,
      ticketPrice,
      currency: ticketPrice === null ? null : currency,
    });
    if (!parsed.success) {
      const mapped = mapIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      return (
        setFieldErrors(mapped),
        setSubmitError(Object.keys(mapped).length > 0 ? null : "m64.action.invalid")
      );
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (isEdit) await updateEvent.mutateAsync({ eventId: event.id, input: parsed.data });
      else await createEvent.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      if (isEdit && isConflictError(err)) return setSubmitError("m64.event.conflictTickets");
      const mapped = mapIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) return (setFieldErrors(mapped), setSubmitError(null));
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Input
        type="text"
        label={t("m64.event.form.title")}
        value={title}
        required
        className="min-h-11"
        onChange={(e) => (setTitle(e.target.value), clear("title"))}
        {...(fieldErrors.title ? { error: t(fieldErrors.title) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("m64.event.form.kind")}
          options={kindOptions}
          value={kind}
          className="min-h-11"
          onChange={(e) => setKind(e.target.value as CampusEventKind)}
        />
        <Select
          label={t("m64.event.form.campus")}
          options={campusOptions}
          value={campusId}
          className="min-h-11"
          onChange={(e) => setCampusId(e.target.value)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m64.event.form.startsAt")}
          value={startsAt}
          required
          className="min-h-11"
          onChange={(e) => (setStartsAt(e.target.value), clear("endsAt"))}
        />
        <Input
          type="datetime-local"
          label={t("m64.event.form.endsAt")}
          value={endsAt}
          required
          className="min-h-11"
          onChange={(e) => (setEndsAt(e.target.value), clear("endsAt"))}
          {...(fieldErrors.endsAt ? { error: t(fieldErrors.endsAt) } : {})}
        />
      </div>
      <Input
        type="text"
        label={t("m64.event.form.venue")}
        value={venue}
        required
        maxLength={100}
        className="min-h-11"
        onChange={(e) => (setVenue(e.target.value), clear("venue"))}
        {...(fieldErrors.venue ? { error: t(fieldErrors.venue) } : {})}
      />
      <fieldset className="space-y-1.5">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m64.event.form.audiences")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {EventAudienceSchema.options.map((aud) => (
            <label
              key={aud}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-default px-3 text-body-sm"
            >
              <input
                type="checkbox"
                checked={audiences.includes(aud)}
                onChange={() => {
                  setAudiences((p) => (p.includes(aud) ? p.filter((a) => a !== aud) : [...p, aud]));
                  clear("audiences");
                }}
              />
              <span>{t(`m64.event.audience.${camel(aud)}`)}</span>
            </label>
          ))}
        </div>
        {fieldErrors.audiences && (
          <p className="text-body-sm text-danger-text">{t(fieldErrors.audiences)}</p>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="text"
          inputMode="numeric"
          label={t("m64.event.form.capacity")}
          description={t("m64.event.form.capacityHint")}
          value={capacityText}
          className="min-h-11"
          onChange={(e) => (setCapacityText(e.target.value), clear("capacity"))}
          {...(fieldErrors.capacity ? { error: t(fieldErrors.capacity) } : {})}
        />
        <Input
          type="text"
          inputMode="decimal"
          label={t("m64.event.form.ticketPrice", { currency })}
          description={t("m64.event.form.ticketPriceHint")}
          value={priceText}
          className="min-h-11"
          onChange={(e) => (setPriceText(e.target.value), clear("ticketPrice"))}
          {...(fieldErrors.ticketPrice ? { error: t(fieldErrors.ticketPrice) } : {})}
        />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m64.action.saving") : t("m64.event.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit event dialog (`m64.events.manage`). */
export function EventDialog({
  event,
  onNotice,
}: {
  readonly event?: CampusEvent;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  const isEdit = event !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isEdit ? "secondary" : "primary"}
          size={isEdit ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m64.event.edit.open" : "m64.event.add.open")}
        </Button>
      }
      title={t(isEdit ? "m64.event.edit.title" : "m64.event.add.title")}
      description={t(isEdit ? "m64.event.edit.description" : "m64.event.add.description")}
    >
      {open && (
        <EventForm
          {...(event ? { event } : {})}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice(isEdit ? "m64.event.updated" : "m64.event.created")}
        />
      )}
    </Modal>
  );
}

const NEXT_STATUSES: Readonly<
  Record<CampusEventStatus, readonly ("published" | "completed" | "cancelled")[]>
> = {
  draft: ["published", "cancelled"],
  published: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const STATUS_META = {
  published: {
    button: "m64.event.statusAction.publish",
    title: "m64.event.statusAction.publishTitle",
    confirm: "m64.event.statusAction.publishConfirm",
    done: "m64.event.published",
    variant: "primary",
  },
  completed: {
    button: "m64.event.statusAction.complete",
    title: "m64.event.statusAction.completeTitle",
    confirm: "m64.event.statusAction.completeConfirm",
    done: "m64.event.completed",
    variant: "secondary",
  },
  cancelled: {
    button: "m64.event.statusAction.cancel",
    title: "m64.event.statusAction.cancelTitle",
    confirm: "m64.event.statusAction.cancelConfirm",
    done: "m64.event.cancelled",
    variant: "danger",
  },
} as const;

/** Online-only event status transitions (`m64.events.manage`, with confirmation). */
export function EventStatusActions({
  event,
  onNotice,
}: {
  readonly event: CampusEvent;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const updateEvent = useUpdateEvent();
  const [target, setTarget] = useState<"published" | "completed" | "cancelled" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const allowed = NEXT_STATUSES[event.status];
  if (!canManage || allowed.length === 0) return null;

  async function confirmTransition(next: "published" | "completed" | "cancelled") {
    if (!online) return setError("m64.action.offline");
    setError(null);
    try {
      await updateEvent.mutateAsync({ eventId: event.id, input: { status: next } });
      setTarget(null);
      onNotice(STATUS_META[next].done);
    } catch (err) {
      setError(m64ErrorKey(err));
    }
  }

  return (
    <>
      {allowed.map((next) => {
        const meta = STATUS_META[next];
        return (
          <Modal
            key={next}
            open={target === next}
            onOpenChange={(isOpen) => (setTarget(isOpen ? next : null), !isOpen && setError(null))}
            trigger={
              <Button
                type="button"
                variant={meta.variant}
                size="sm"
                className="min-h-11"
                disabled={!online || updateEvent.isPending}
              >
                {t(meta.button)}
              </Button>
            }
            title={t(meta.title)}
            description={t(meta.confirm)}
          >
            {target === next && (
              <div className="space-y-4">
                {!online && (
                  <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>
                )}
                {error && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {t(error)}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={updateEvent.isPending}
                    onClick={() => setTarget(null)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    type="button"
                    variant={meta.variant}
                    className="min-h-11"
                    disabled={!online || updateEvent.isPending}
                    onClick={() => void confirmTransition(next)}
                  >
                    {updateEvent.isPending ? t("m64.action.saving") : t(meta.button)}
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        );
      })}
    </>
  );
}
