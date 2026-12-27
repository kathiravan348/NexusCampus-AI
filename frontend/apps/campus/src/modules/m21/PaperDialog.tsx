import { ExamPaperInputSchema, type Exam, type ExamPaper } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useClassGroups,
  useRooms,
  useSaveExamPaper,
  useSubjectOfferings,
  useSubjectOfferingsByIds,
  useSubjects,
} from "@nexus/services";
import { Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "../m18/feeForm";

const FORM = "m21-paper-form";
const REFUSED: Readonly<Record<string, MessageKey>> = {
  subjectOfferingId: "m21.setup.subjectTaken",
  date: "m21.setup.dayWrong",
  roomIds: "m21.setup.roomsWrong",
  status: "m21.setup.notPlanned",
  revaluation: "m21.setup.hasRequests",
};

export interface PaperDialogProps {
  readonly exam: Exam;
  /** `null` adds a paper. */
  readonly paper: ExamPaper | null;
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds or changes a paper of a planned exam (NEX-812). */
export function PaperDialog({ exam, paper, online, onClose }: PaperDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveExamPaper();
  const subjects = new Map(useSubjects().data?.items.map((row) => [row.id, row.name]));
  const groups = (useClassGroups().data?.items ?? []).filter(
    (row) => row.institutionId === exam.institutionId && row.academicYearId === exam.academicYearId,
  );
  const rooms = (useRooms().data?.items ?? []).filter(
    (row) =>
      row.institutionId === exam.institutionId &&
      (row.active || paper?.roomIds.includes(row.id) === true),
  );
  const own = useSubjectOfferingsByIds([paper?.subjectOfferingId]).data?.[0];
  const [group, setGroup] = useState("");
  const [subject, setSubject] = useState(paper?.subjectOfferingId ?? "");
  const [fields, setFields] = useState({
    date: paper?.date ?? exam.startsOn,
    start: paper?.start ?? "",
    end: paper?.end ?? "",
    maxMarks: String(paper?.maxMarks ?? ""),
  });
  const [roomIds, setRoomIds] = useState<readonly string[]>(paper?.roomIds ?? []);
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  // A saved paper waits for its own class, so that it never gets the subject of another one.
  const groupId = group || (paper ? own?.classGroupId : groups[0]?.id) || "";
  const choices = useSubjectOfferings(null, groupId, groupId !== "").data?.items ?? [];
  const input = {
    subjectOfferingId: choices.some((row) => row.id === subject) ? subject : (choices[0]?.id ?? ""),
    date: fields.date,
    start: fields.start,
    end: fields.end,
    roomIds,
    maxMarks: fields.maxMarks.trim() === "" ? Number.NaN : Number(fields.maxMarks),
  };
  const problems = tried ? problemsOf(ExamPaperInputSchema, input) : new Set<string>();
  const set = (change: Partial<typeof fields>) => setFields({ ...fields, ...change });
  const wrong = (field: keyof typeof fields, key: MessageKey) =>
    problems.has(field) ? t(fields[field] === "" ? "common.required" : key) : undefined;

  async function submit() {
    setTried(true);
    setAlert(null);
    const parsed = ExamPaperInputSchema.safeParse(input);
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      await save.mutateAsync({ id: paper?.id ?? null, examId: exam.id, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      setAlert(REFUSED[refusedPath(error)?.path ?? ""] ?? "m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={t(paper ? "m21.setup.editPaper" : "m21.setup.addPaper")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={save.isPending}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form
        id={FORM}
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormAlert messageKey={alert} />
        {paper && <p className="text-body-sm text-text-secondary">{t("m21.setup.seatsLost")}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("m21.setup.group")}
            required
            value={groupId}
            options={groups.map((row) => ({ value: row.id, label: row.name }))}
            onChange={(event) => setGroup(event.target.value)}
          />
          <Select
            label={t("m21.setup.subject")}
            required
            value={input.subjectOfferingId}
            error={problems.has("subjectOfferingId") ? t("m21.setup.noSubject") : undefined}
            options={choices.map((row) => ({
              value: row.id,
              label: subjects.get(row.subjectId) ?? row.id,
            }))}
            onChange={(event) => setSubject(event.target.value)}
          />
          <Input
            type="date"
            label={t("m21.setup.date")}
            required
            min={exam.startsOn}
            max={exam.endsOn}
            value={fields.date}
            error={wrong("date", "m21.setup.dayWrong")}
            onChange={(event) => set({ date: event.target.value })}
          />
          <Input
            numeric
            inputMode="decimal"
            label={t("m21.setup.maxMarks")}
            required
            value={fields.maxMarks}
            error={wrong("maxMarks", "m21.setup.maxInvalid")}
            onChange={(event) => set({ maxMarks: event.target.value })}
          />
          <Input
            type="time"
            label={t("m21.setup.start")}
            required
            value={fields.start}
            error={wrong("start", "common.required")}
            onChange={(event) => set({ start: event.target.value })}
          />
          <Input
            type="time"
            label={t("m21.setup.end")}
            required
            value={fields.end}
            error={wrong("end", "m21.setup.endBeforeStart")}
            onChange={(event) => set({ end: event.target.value })}
          />
        </div>
        <fieldset className="space-y-2 rounded-md border border-border-default p-3">
          <legend className="px-1 text-body font-semibold">{t("m21.setup.rooms")}</legend>
          <p className="text-body-sm text-text-secondary">{t("m21.setup.roomsHint")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {rooms.map((room) => (
              <Checkbox
                key={room.id}
                label={
                  room.capacity === null
                    ? room.name
                    : t("m21.setup.roomSeats", { name: room.name, seats: room.capacity })
                }
                checked={roomIds.includes(room.id)}
                onCheckedChange={(on) =>
                  setRoomIds(
                    on === true ? [...roomIds, room.id] : roomIds.filter((id) => id !== room.id),
                  )
                }
              />
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
