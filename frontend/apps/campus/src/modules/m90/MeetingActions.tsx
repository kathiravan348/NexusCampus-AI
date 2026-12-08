import {
  GovernanceMeetingCancelInputSchema,
  GovernanceMeetingInputSchema,
  GovernanceResolutionInputSchema,
  GovernanceResolutionOutcomeSchema,
  type GovernanceBody,
  type GovernanceMeeting,
} from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useCancelGovernanceMeeting,
  useHoldGovernanceMeeting,
  useRecordGovernanceResolution,
  useScheduleGovernanceMeeting,
} from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, type FormEvent, type RefObject } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useM90Action, useM90Dialog } from "./actionError";

type Kind = "schedule" | "cancel" | "resolution";
type Props = {
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
} & (
  | { readonly bodies: readonly GovernanceBody[]; readonly meeting?: never }
  | { readonly meeting: GovernanceMeeting; readonly bodies?: never }
);

const titles = {
  schedule: "m90.meeting.schedule",
  cancel: "m90.meeting.cancel",
  resolution: "m90.meeting.recordResolution",
} satisfies Record<Kind, MessageKey>;

function meetingInstant(value: string, timeZone: string) {
  const wallTime = Date.parse(`${value}Z`);
  if (Number.isNaN(wallTime)) return "";
  const formatter = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const offset = (instant: number) => {
    const zone = formatter.formatToParts(instant).find((part) => part.type === "timeZoneName");
    const match = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(zone?.value ?? "");
    if (!match) return 0;
    const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
    return (match[1] === "-" ? -1 : 1) * seconds * 1000;
  };
  // Check both offsets around a clock change. An omitted local time matches neither offset.
  const day = 24 * 60 * 60 * 1000;
  const candidates = [wallTime - offset(wallTime - day), wallTime - offset(wallTime + day)];
  const matches = candidates.filter((instant) => instant + offset(instant) === wallTime);
  return matches.length ? new Date(Math.min(...matches)).toISOString() : "";
}

export function MeetingActions({ online, bodies, meeting, focusTarget }: Props) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const number = (value: number) =>
    formatNumber(value, isPseudoLocale(locale) ? SOURCE_LOCALE : locale);
  const action = useM90Action(true, online);
  const { dialog, open, close } = useM90Dialog<Kind>(action, focusTarget);
  const clientId = useRef("");
  const schedule = useScheduleGovernanceMeeting();
  const hold = useHoldGovernanceMeeting();
  const cancel = useCancelGovernanceMeeting();
  const record = useRecordGovernanceResolution();
  const disabled = !online || action.busy;
  const scheduled = meeting?.status === "scheduled";
  const offlineHint = online ? undefined : "m90-offline";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    let saved = false;
    if (dialog === "schedule") {
      const parsed = GovernanceMeetingInputSchema.safeParse({
        clientId: clientId.current,
        bodyId: value("body"),
        title: value("title"),
        startsAt: meetingInstant(value("start"), timeZone),
        endsAt: meetingInstant(value("end"), timeZone),
        location: value("location") || null,
        agenda: value("agenda")
          .split(/\r?\n/)
          .map((title) => title.trim())
          .filter(Boolean)
          .map((title, index) => ({
            order: index + 1,
            title,
            presenterStaffProfileId: null,
            paperFileIds: [],
          })),
      });
      if (!parsed.success) return action.setError("m90.meeting.scheduleInvalid");
      saved = await action.run(async () => {
        await schedule.mutateAsync(parsed.data);
        return "m90.meeting.scheduled";
      });
    } else if (dialog === "cancel" && meeting?.status === "scheduled") {
      const parsed = GovernanceMeetingCancelInputSchema.safeParse({
        cancelReason: value("reason"),
      });
      if (!parsed.success) return action.setError("m90.meeting.reasonInvalid");
      saved = await action.run(async () => {
        await cancel.mutateAsync({ meetingId: meeting.id, input: parsed.data });
        return "m90.meeting.cancelled";
      });
    } else if (dialog === "resolution" && meeting?.status === "held") {
      const votes = (name: string) => (value(name) === "" ? NaN : Number(value(name)));
      const parsed = GovernanceResolutionInputSchema.safeParse({
        clientId: clientId.current,
        meetingId: meeting.id,
        agendaOrder: Number(value("agendaOrder")),
        number: value("number"),
        text: value("text"),
        votesFor: votes("votesFor"),
        votesAgainst: votes("votesAgainst"),
        abstentions: votes("abstentions"),
        outcome: value("outcome"),
      });
      if (!parsed.success) return action.setError("m90.meeting.resolutionInvalid");
      saved = await action.run(async () => {
        await record.mutateAsync(parsed.data);
        return "m90.meeting.resolutionRecorded";
      });
    }
    if (saved) close();
  }

  function trigger(kind: Kind) {
    return (
      <Button
        className="min-h-11"
        disabled={disabled || (kind === "schedule" && !bodies?.length)}
        aria-describedby={offlineHint}
        onClick={(event) => {
          if (kind !== "cancel") clientId.current = globalThis.crypto.randomUUID();
          open(kind, event.currentTarget);
        }}
      >
        {t(kind === "cancel" ? "common.cancel" : titles[kind])}
      </Button>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {bodies && trigger("schedule")}
        {scheduled && Date.parse(meeting.startsAt) <= Date.now() && (
          <Button
            className="min-h-11"
            disabled={disabled}
            aria-describedby={offlineHint}
            onClick={() => {
              void action
                .run(async () => {
                  await hold.mutateAsync({ meetingId: meeting.id });
                  return "m90.meeting.markedHeld";
                })
                .then((saved) => {
                  if (saved) focusTarget.current?.focus();
                });
            }}
          >
            {t("m90.meeting.hold")}
          </Button>
        )}
        {scheduled && trigger("cancel")}
        {meeting?.status === "held" && trigger("resolution")}
      </div>
      <Modal
        open={dialog !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) close(true);
        }}
        title={t(titles[dialog ?? "schedule"])}
        description={dialog === "cancel" ? t("m90.meeting.cancelDescription") : undefined}
      >
        <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
          <fieldset className="min-w-0 space-y-3" disabled={disabled}>
            {dialog === "schedule" && (
              <>
                <Select
                  className="min-h-11"
                  label={t("m90.meeting.body")}
                  name="body"
                  required
                  options={(bodies ?? []).map(({ id, name }) => ({ value: id, label: name }))}
                />
                <Input
                  name="title"
                  label={t("m90.meeting.titleField")}
                  className="min-h-11"
                  required
                />
                {(["start", "end"] as const).map((field) => (
                  <Input
                    key={field}
                    className="min-h-11"
                    name={field}
                    type="datetime-local"
                    label={t(`m90.meeting.${field}`, { timeZone })}
                    required
                  />
                ))}
                <Input
                  name="location"
                  label={t("m90.meeting.location")}
                  className="min-h-11"
                  maxLength={200}
                />
                <Textarea name="agenda" label={t("m90.meeting.agendaLines")} required />
              </>
            )}
            {dialog === "cancel" && (
              <Textarea name="reason" label={t("m90.meeting.reason")} maxLength={300} required />
            )}
            {dialog === "resolution" && meeting && (
              <>
                <Select
                  name="agendaOrder"
                  className="min-h-11"
                  label={t("m90.meeting.agendaItem")}
                  required
                  options={meeting.agenda.map(({ order, title }) => ({
                    value: String(order),
                    label: t("m90.meeting.agendaOption", { number: number(order), title }),
                  }))}
                />
                <Input
                  name="number"
                  className="min-h-11"
                  label={t("m90.meeting.resolutionNumber")}
                  maxLength={31}
                  required
                />
                <Textarea
                  name="text"
                  label={t("m90.meeting.resolutionText")}
                  maxLength={2000}
                  required
                />
                <div className="grid gap-2 sm:grid-cols-3">
                  {(["votesFor", "votesAgainst", "abstentions"] as const).map((field) => (
                    <Input
                      key={field}
                      name={field}
                      className="min-h-11"
                      type="number"
                      label={t(`m90.meeting.${field}`)}
                      min={0}
                      step={1}
                      defaultValue="0"
                      required
                    />
                  ))}
                </div>
                <Select
                  name="outcome"
                  className="min-h-11"
                  label={t("m90.meeting.outcome")}
                  required
                  options={GovernanceResolutionOutcomeSchema.options.map((value) => ({
                    value,
                    label: t(`m90.meeting.outcome.${value}`),
                  }))}
                />
              </>
            )}
          </fieldset>
          {dialog && action.error && <p role="alert">{t(action.error)}</p>}
          {!online && <p>{t("m90.action.offline")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={action.busy}
              onClick={() => close(true)}
            >
              {t(dialog === "cancel" ? "m90.action.back" : "common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={disabled}>
              {t(dialog === "cancel" ? "m90.action.confirm" : "common.save")}
            </Button>
          </div>
        </form>
      </Modal>
      {!dialog && action.error && <p role="alert">{t(action.error)}</p>}
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}
