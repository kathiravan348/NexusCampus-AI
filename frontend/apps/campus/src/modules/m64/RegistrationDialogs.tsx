import {
  EventRegistrationInputSchema,
  type AttendeeKind,
  type CampusEvent,
  type EventAudience,
  type EventRegistration,
  type TicketPayment,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useCancelRegistration,
  useLearners,
  useMe,
  usePeople,
  useRegisterForEvent,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  isConflictError,
  m64ErrorKey,
  serverFieldPaths,
  useM64Permission,
  useOwnStaffProfileId,
} from "./actionError";

type FieldName = "eventId" | "attendeeRefId" | "guestName" | "ticketCount" | "providerReference";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const AUDIENCE_FOR: Readonly<Record<AttendeeKind, EventAudience>> = {
  learner: "learners",
  staff: "staff",
  guardian: "guardians",
  guest: "public",
};

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  eventId: "m64.registration.form.eventRequired",
  attendeeRefId: "m64.registration.form.attendeeRequired",
  guestName: "m64.registration.form.guestNameRequired",
  ticketCount: "m64.registration.form.ticketCountInvalid",
  providerReference: "m64.registration.form.providerReferenceRequired",
};

interface AttendeeOption {
  readonly value: string;
  readonly kind: AttendeeKind;
  readonly refId: string | null;
  readonly label: string;
}

function RegisterForm({
  events,
  canManage,
  onClose,
  onSuccess,
}: {
  readonly events: readonly CampusEvent[];
  readonly canManage: boolean;
  readonly onClose: () => void;
  readonly onSuccess: (status: EventRegistration["status"]) => void;
}) {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const ownStaffId = useOwnStaffProfileId();
  const learners = useLearners();
  const people = usePeople();
  const register = useRegisterForEvent();

  const publishedEvents = useMemo(() => events.filter((e) => e.status === "published"), [events]);
  const [eventId, setEventId] = useState("");
  const [attendeeKey, setAttendeeKey] = useState("");
  const [guestName, setGuestName] = useState("");
  const [ticketText, setTicketText] = useState("1");
  const [paymentChoice, setPaymentChoice] = useState<TicketPayment>("wallet");
  const [providerReference, setProviderReference] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveEventId = eventId || publishedEvents[0]?.id || "";
  const selectedEvent = publishedEvents.find((e) => e.id === effectiveEventId) ?? null;

  const allAttendees = useMemo<readonly AttendeeOption[]>(() => {
    const out: AttendeeOption[] = [];
    const seen = new Set<string>();
    const names = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    for (const l of learners.data?.items ?? []) {
      const value = `learner:${l.roleProfileId}`;
      if (seen.has(value)) continue;
      seen.add(value);
      out.push({
        value,
        kind: "learner",
        refId: l.roleProfileId,
        label: names.get(l.personId) ?? t("m64.registration.attendeeKind.learner"),
      });
    }
    const selfLearner = me.data?.roleProfiles.find(
      (r) => r.kind === "learner" && r.status === "active",
    );
    if (selfLearner && !seen.has(`learner:${selfLearner.id}`)) {
      out.push({
        value: `learner:${selfLearner.id}`,
        kind: "learner",
        refId: selfLearner.id,
        label:
          me.data?.person.preferredName ?? me.data?.person.legalName ?? t("m64.registration.you"),
      });
    }
    if (ownStaffId) {
      out.push({
        value: `staff:${ownStaffId}`,
        kind: "staff",
        refId: ownStaffId,
        label: t("m64.registration.form.selfStaff"),
      });
    }
    const isGuardian = me.data?.roleProfiles.some(
      (r) => r.kind === "guardian" && r.status === "active",
    );
    if (isGuardian && me.data?.person.id) {
      out.push({
        value: `guardian:${me.data.person.id}`,
        kind: "guardian",
        refId: me.data.person.id,
        label: t("m64.registration.form.selfGuardian"),
      });
    }
    if (canManage) {
      out.push({
        value: "guest",
        kind: "guest",
        refId: null,
        label: t("m64.registration.form.guestOption"),
      });
    }
    return out;
  }, [learners.data, people.data, me.data, ownStaffId, canManage, t]);

  const attendeeOptions = useMemo(() => {
    if (!selectedEvent) return allAttendees;
    const filtered = allAttendees.filter((o) =>
      selectedEvent.audiences.includes(AUDIENCE_FOR[o.kind]),
    );
    return filtered.length > 0 ? filtered : allAttendees;
  }, [allAttendees, selectedEvent]);

  const effectiveAttendee =
    attendeeOptions.find((o) => o.value === attendeeKey) ?? attendeeOptions[0] ?? null;
  const isFree = selectedEvent ? selectedEvent.ticketPrice === null : true;
  const paymentChoices: readonly TicketPayment[] = isFree
    ? ["free"]
    : effectiveAttendee?.kind === "learner"
      ? ["wallet", "online"]
      : ["online"];
  const effectivePayment: TicketPayment = paymentChoices.includes(paymentChoice)
    ? paymentChoice
    : (paymentChoices[0] ?? "free");

  const clear = (field: FieldName) => (
    setFieldErrors((prev) => ({ ...prev, [field]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");
    const errors: FieldErrors = {};
    if (!selectedEvent) errors.eventId = "m64.registration.form.eventRequired";
    if (!effectiveAttendee) errors.attendeeRefId = "m64.registration.form.attendeeRequired";
    if (effectiveAttendee?.kind === "guest" && !guestName.trim())
      errors.guestName = "m64.registration.form.guestNameRequired";
    const tickets = /^\d+$/.test(ticketText.trim()) ? Number(ticketText.trim()) : NaN;
    if (!Number.isInteger(tickets) || tickets < 1 || tickets > 10)
      errors.ticketCount = "m64.registration.form.ticketCountInvalid";
    if (effectivePayment === "online" && !providerReference.trim())
      errors.providerReference = "m64.registration.form.providerReferenceRequired";
    if (Object.keys(errors).length > 0 || !selectedEvent || !effectiveAttendee) {
      return (setFieldErrors(errors), setSubmitError(null));
    }

    const parsed = EventRegistrationInputSchema.safeParse({
      eventId: selectedEvent.id,
      attendeeKind: effectiveAttendee.kind,
      attendeeRefId: effectiveAttendee.kind === "guest" ? null : effectiveAttendee.refId,
      guestName: effectiveAttendee.kind === "guest" ? guestName.trim() : null,
      ticketCount: tickets,
      payment: effectivePayment,
      providerReference: effectivePayment === "online" ? providerReference.trim() : null,
    });
    if (!parsed.success) return setSubmitError("m64.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      const result = await register.mutateAsync(parsed.data);
      onClose();
      onSuccess(result.status);
    } catch (err) {
      if (isConflictError(err)) return setSubmitError("m64.registration.conflict");
      const next: FieldErrors = {};
      for (const path of serverFieldPaths(err))
        if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m64.registration.form.event")}
        options={publishedEvents.map((ev) => ({ value: ev.id, label: ev.title }))}
        value={effectiveEventId}
        required
        className="min-h-11"
        onChange={(e) => (setEventId(e.target.value), clear("eventId"))}
        {...(fieldErrors.eventId ? { error: t(fieldErrors.eventId) } : {})}
      />
      <Select
        label={t("m64.registration.form.attendee")}
        options={attendeeOptions.map((o) => ({ value: o.value, label: o.label }))}
        value={effectiveAttendee?.value ?? ""}
        required
        className="min-h-11"
        onChange={(e) => (setAttendeeKey(e.target.value), clear("attendeeRefId"))}
        {...(fieldErrors.attendeeRefId ? { error: t(fieldErrors.attendeeRefId) } : {})}
      />
      {canManage && effectiveAttendee?.kind === "guest" && (
        <Input
          type="text"
          label={t("m64.registration.form.guestName")}
          value={guestName}
          required
          className="min-h-11"
          onChange={(e) => (setGuestName(e.target.value), clear("guestName"))}
          {...(fieldErrors.guestName ? { error: t(fieldErrors.guestName) } : {})}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="text"
          inputMode="numeric"
          label={t("m64.registration.form.ticketCount")}
          value={ticketText}
          required
          className="min-h-11"
          onChange={(e) => (setTicketText(e.target.value), clear("ticketCount"))}
          {...(fieldErrors.ticketCount ? { error: t(fieldErrors.ticketCount) } : {})}
        />
        <Select
          label={t("m64.registration.form.payment")}
          options={paymentChoices.map((p) => ({
            value: p,
            label: t(`m64.registration.payment.${camel(p)}`),
          }))}
          value={effectivePayment}
          className="min-h-11"
          onChange={(e) => (
            setPaymentChoice(e.target.value as TicketPayment),
            clear("providerReference")
          )}
        />
      </div>
      {effectivePayment === "online" && (
        <Input
          type="text"
          label={t("m64.registration.form.providerReference")}
          value={providerReference}
          required
          maxLength={100}
          className="min-h-11"
          onChange={(e) => (setProviderReference(e.target.value), clear("providerReference"))}
          {...(fieldErrors.providerReference ? { error: t(fieldErrors.providerReference) } : {})}
        />
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={register.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={
            !online || register.isPending || publishedEvents.length === 0 || !effectiveAttendee
          }
        >
          {register.isPending ? t("m64.action.saving") : t("m64.registration.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only event registration dialog (`m64.registration.create` or `m64.events.manage`). */
export function RegisterDialog({
  events,
  onNotice,
}: {
  readonly events: readonly CampusEvent[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const canRegister = useM64Permission("m64.registration.create");
  const [open, setOpen] = useState(false);

  if (!canManage && !canRegister) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m64.registration.add.open")}
        </Button>
      }
      title={t("m64.registration.add.title")}
      description={t("m64.registration.add.description")}
    >
      {open && (
        <RegisterForm
          events={events}
          canManage={canManage}
          onClose={() => setOpen(false)}
          onSuccess={(status) =>
            onNotice(
              status === "waitlisted"
                ? "m64.registration.waitlisted"
                : "m64.registration.registered",
            )
          }
        />
      )}
    </Modal>
  );
}

/** Online-only cancel registration action with confirmation (refund note for wallet payments). */
export function CancelRegistrationButton({
  registration,
  onNotice,
}: {
  readonly registration: EventRegistration;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const canRegister = useM64Permission("m64.registration.create");
  const cancelReg = useCancelRegistration();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const cancellable = registration.status === "registered" || registration.status === "waitlisted";
  if ((!canManage && !canRegister) || !cancellable) return null;

  async function confirmCancel() {
    if (!online) return setError("m64.action.offline");
    setError(null);
    try {
      await cancelReg.mutateAsync({ registrationId: registration.id });
      setOpen(false);
      onNotice("m64.registration.cancelled");
    } catch (err) {
      setError(m64ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), !next && setError(null))}
      trigger={
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || cancelReg.isPending}
        >
          {t("m64.registration.cancel.open")}
        </Button>
      }
      title={t("m64.registration.cancel.title")}
      description={t(
        registration.payment === "wallet"
          ? "m64.registration.cancel.walletNote"
          : "m64.registration.cancel.confirm",
      )}
    >
      {open && (
        <div className="space-y-4">
          {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={cancelReg.isPending}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || cancelReg.isPending}
              onClick={() => void confirmCancel()}
            >
              {cancelReg.isPending ? t("m64.action.saving") : t("m64.registration.cancel.submit")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
