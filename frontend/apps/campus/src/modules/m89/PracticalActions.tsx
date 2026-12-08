import {
  PracticalLogEntryInputSchema,
  PracticalRejectInputSchema,
  type PracticalLogEntry,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useLearners,
  usePeople,
  useRecordPracticalEntry,
  useRejectPracticalEntry,
  useSignOffPracticalEntry,
  type useAssets,
  type usePracticalCompetencies,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useRef, useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { m89ErrorKey } from "./actionError";
import { PracticalTab, practicalTimeAsUtc, usePendingPracticalWrites } from "./PracticalTab";

type Dialog = { kind: "record"; clientId: string } | { kind: "reject"; entry: PracticalLogEntry };

export function PracticalActions({
  competencies,
  assets,
  staffProfileId,
  manage,
  renderTabs,
}: {
  readonly competencies: ReturnType<typeof usePracticalCompetencies>;
  readonly assets: ReturnType<typeof useAssets>;
  readonly staffProfileId: string | null;
  readonly manage: boolean;
  readonly renderTabs: (practical: ReactNode) => ReactNode;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const online = useOnline();
  const learners = useLearners();
  const people = usePeople();
  const recordEntry = useRecordPracticalEntry();
  const signOffEntry = useSignOffPracticalEntry();
  const rejectEntry = useRejectPracticalEntry();
  const [pending, setPending] = usePendingPracticalWrites();
  const queued = pending?.signOffs ?? null;
  const [learnerId, setLearnerId] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [noteError, setNoteError] = useState<MessageKey | null>(null);
  const [status, setStatus] = useState<MessageKey | null>(null);
  const flight = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const fallbackRef = useRef<HTMLHeadingElement | null>(null);
  const names = new Map(
    people.data?.items.map((person) => [person.id, person.preferredName || person.legalName]),
  );
  const learnerOptions =
    learners.data?.items.flatMap((learner) => {
      const name = names.get(learner.personId);
      return name ? [{ value: learner.id, label: name }] : [];
    }) ?? [];
  const activeLearner = learnerOptions.some((option) => option.value === learnerId)
    ? learnerId
    : "";
  const canDecide = (entry: PracticalLogEntry) =>
    staffProfileId !== null &&
    entry.status === "submitted" &&
    (manage || entry.supervisorStaffProfileId === staffProfileId);

  function close() {
    setDialog(null);
    setError(null);
    const trigger = triggerRef.current;
    const fallback = fallbackRef.current;
    requestAnimationFrame(() => {
      if (trigger?.isConnected && !trigger.disabled) trigger.focus();
      else fallback?.focus();
    });
  }

  function open(next: Dialog, trigger: HTMLButtonElement) {
    if (flight.current) return;
    triggerRef.current = trigger;
    fallbackRef.current = trigger.closest("li")?.querySelector("h3") ?? null;
    setError(null);
    setNoteError(null);
    setStatus(null);
    setDialog(next);
  }

  async function save(action: () => Promise<void>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await action();
    } catch (cause) {
      setError(m89ErrorKey(cause));
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  function submit(data: FormData) {
    if (!dialog || !staffProfileId || !activeLearner || flight.current) return;
    const field = (key: string) => String(data.get(key) ?? "").trim();
    const note = field("note");
    if (dialog.kind === "reject") {
      const parsed = PracticalRejectInputSchema.safeParse({ note });
      if (!parsed.success) {
        setNoteError(note ? "m89.action.noteLength" : "common.required");
        return;
      }
      if (!online || !navigator.onLine) {
        setError("m89.action.offline");
        return;
      }
      if (!canDecide(dialog.entry) || !queued || queued.has(dialog.entry.id)) return;
      void save(async () => {
        await rejectEntry.mutateAsync({ entryId: dialog.entry.id, input: parsed.data });
        close();
        setStatus("m89.action.rejected");
      });
    } else {
      const parsed = PracticalLogEntryInputSchema.safeParse({
        clientId: dialog.clientId,
        learnerId: activeLearner,
        competencyId: field("competency"),
        startedAt: practicalTimeAsUtc(field("start"), timeZone),
        endedAt: practicalTimeAsUtc(field("end"), timeZone),
        assetId: field("asset") || null,
        note: note || null,
        evidenceFileIds: [],
      });
      if (!parsed.success) {
        setError("m89.action.invalid");
        return;
      }
      void save(async () => {
        const result = await recordEntry.mutateAsync(parsed.data);
        close();
        if (result.queued) {
          setPending((current) => ({ signOffs: current?.signOffs ?? new Set(), recording: true }));
        } else {
          setStatus("m89.action.recorded");
        }
      });
    }
  }

  const practical = (
    <div className="space-y-4">
      {!learners.data || !people.data ? (
        <TimeQueryState query={!learners.data ? learners : people} />
      ) : (
        <Select
          label={t("m89.practical.learner")}
          value={activeLearner}
          onChange={(event) => {
            setLearnerId(event.target.value);
            setStatus(null);
            setError(null);
          }}
          options={[{ value: "", label: t("m89.practical.chooseLearner") }, ...learnerOptions]}
          className="min-h-11"
          containerClassName="max-w-sm"
        />
      )}
      {activeLearner && (
        <PracticalTab
          learnerId={activeLearner}
          competencies={competencies}
          canRecord={staffProfileId !== null}
          busy={busy}
          queued={queued}
          online={online}
          canDecide={canDecide}
          record={(trigger) => open({ kind: "record", clientId: crypto.randomUUID() }, trigger)}
          signOff={(entry) => {
            if (!canDecide(entry) || !queued || queued.has(entry.id)) return;
            void save(async () => {
              const result = await signOffEntry.mutateAsync({ entryId: entry.id });
              if (result.queued) {
                setPending((current) => ({
                  signOffs: new Set([...(current?.signOffs ?? []), entry.id]),
                  recording: current?.recording ?? false,
                }));
              } else {
                setStatus("m89.action.signedOff");
              }
            });
          }}
          reject={(entry, trigger) => open({ kind: "reject", entry }, trigger)}
        />
      )}
      {!dialog && error && (
        <p role="alert" className="text-danger-text">
          {t(error)}
        </p>
      )}
      <p role="status" className="text-body-sm text-text-secondary">
        {pending?.recording || queued?.size ? t("m89.action.queued") : status ? t(status) : null}
      </p>
    </div>
  );

  const rejecting = dialog?.kind === "reject";
  return (
    <>
      {renderTabs(practical)}
      <Modal
        open={dialog !== null}
        onOpenChange={(next) => {
          if (!next && !flight.current) close();
        }}
        title={t(rejecting ? "m89.action.reject" : "m89.action.record")}
        description={t(rejecting ? "m89.reject.confirm" : "m89.record.timeZone", { timeZone })}
      >
        {dialog && (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit(new FormData(event.currentTarget));
            }}
          >
            <fieldset disabled={busy} className="min-w-0 space-y-3">
              {dialog.kind === "record" && (
                <>
                  <Select
                    name="competency"
                    label={t("m89.record.competency")}
                    className="min-h-11"
                    options={[
                      { value: "", label: t("m89.record.chooseCompetency") },
                      ...(competencies.data?.items ?? [])
                        .filter((row) => row.active)
                        .map((row) => ({ value: row.id, label: row.title })),
                    ]}
                  />
                  <Input
                    name="start"
                    label={t("m89.record.start")}
                    type="datetime-local"
                    className="min-h-11"
                  />
                  <Input
                    name="end"
                    label={t("m89.record.end")}
                    type="datetime-local"
                    className="min-h-11"
                  />
                  {assets.data ? (
                    <Select
                      name="asset"
                      label={t("m89.record.asset")}
                      className="min-h-11"
                      options={[
                        { value: "", label: t("m89.record.noAsset") },
                        ...assets.data.items.map((row) => ({ value: row.id, label: row.name })),
                      ]}
                    />
                  ) : (
                    <Input name="asset" label={t("m89.record.assetId")} className="min-h-11" />
                  )}
                </>
              )}
              <Input
                name="note"
                label={t(rejecting ? "m89.reject.note" : "m89.record.note")}
                className="min-h-11"
                required={rejecting}
                maxLength={500}
                error={noteError ? t(noteError) : undefined}
                onChange={() => setNoteError(null)}
              />
            </fieldset>
            {rejecting && !online && <p>{t("m89.action.offline")}</p>}
            {error && (
              <p role="alert" className="text-danger-text">
                {t(error)}
              </p>
            )}
            <fieldset disabled={busy} className="flex min-w-0 flex-wrap gap-2">
              <Button type="button" className="min-h-11" variant="secondary" onClick={close}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" className="min-h-11" disabled={rejecting && !online}>
                {t(rejecting ? "m89.reject.submit" : "common.save")}
              </Button>
            </fieldset>
          </form>
        )}
      </Modal>
    </>
  );
}
