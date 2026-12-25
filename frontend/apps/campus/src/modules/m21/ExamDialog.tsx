import { ExamInputSchema, type Exam, type Institution } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCalendars, useSaveExam } from "@nexus/services";
import { Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, FormFooter, institutionOptions, refusedPath } from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "../m18/feeForm";

const FORM = "m21-exam-form";
const REFUSED: Readonly<Record<string, MessageKey>> = {
  name: "m21.setup.nameTaken",
  startsOn: "m21.setup.datesWrong",
  endsOn: "m21.setup.datesWrong",
  status: "m21.setup.notPlanned",
};

export interface ExamDialogProps {
  /** `null` adds an exam. */
  readonly exam: Exam | null;
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
  readonly onSaved: (row: Exam) => void;
}

/** Adds or changes an exam (NEX-812). */
export function ExamDialog({ exam, institutions, online, onClose, onSaved }: ExamDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveExam();
  const [institutionId, setInstitutionId] = useState(
    exam?.institutionId ?? institutions[0]?.id ?? "",
  );
  const calendars = useCalendars(institutionId || null);
  const years = [...(calendars.data?.items ?? [])].sort((a, b) =>
    b.startsOn.localeCompare(a.startsOn),
  );
  const [yearId, setYearId] = useState(exam?.academicYearId ?? "");
  const [name, setName] = useState(exam?.name ?? "");
  const [startsOn, setStartsOn] = useState(exam?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(exam?.endsOn ?? "");
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const input = {
    institutionId,
    academicYearId: yearId || (years[0]?.id ?? ""),
    name,
    startsOn,
    endsOn,
  };
  const problems = tried ? problemsOf(ExamInputSchema, input) : new Set<string>();

  async function submit() {
    setTried(true);
    setAlert(null);
    const parsed = ExamInputSchema.safeParse(input);
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      const row = await save.mutateAsync({ id: exam?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onSaved(row);
    } catch (error) {
      setAlert(REFUSED[refusedPath(error)?.path ?? ""] ?? "m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(exam ? "m21.setup.editExam" : "m21.setup.addExam")}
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
        {!exam && institutions.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            required
            value={institutionId}
            options={institutionOptions(institutions)}
            onChange={(event) => {
              setInstitutionId(event.target.value);
              setYearId("");
            }}
          />
        )}
        {!exam && (
          <Select
            label={t("m21.setup.year")}
            required
            value={input.academicYearId}
            options={years.map((row) => ({ value: row.id, label: row.academicYear }))}
            onChange={(event) => setYearId(event.target.value)}
          />
        )}
        <Input
          label={t("m15.addDialog.name")}
          required
          maxLength={200}
          value={name}
          error={problems.has("name") ? t("common.required") : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            type="date"
            label={t("m21.setup.startsOn")}
            required
            value={startsOn}
            error={problems.has("startsOn") ? t("common.required") : undefined}
            onChange={(event) => setStartsOn(event.target.value)}
          />
          <Input
            type="date"
            label={t("m21.setup.endsOn")}
            required
            value={endsOn}
            error={
              problems.has("endsOn")
                ? t(endsOn ? "m21.setup.endBeforeStart" : "common.required")
                : undefined
            }
            onChange={(event) => setEndsOn(event.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}
