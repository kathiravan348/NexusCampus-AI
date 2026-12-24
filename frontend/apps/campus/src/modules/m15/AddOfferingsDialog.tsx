import { SubjectOfferingsInputSchema, type ClassGroup, type Subject } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddSubjectOfferings, useSubjectOfferings } from "@nexus/services";
import { Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { FormAlert, FormFooter, refusedPath } from "./structureForm";
import { useTeacherOptions } from "./teachers";

const FORM = "m15-offerings-form";

interface Row {
  readonly teacher: string;
  readonly weekly: string;
}

export interface AddOfferingsDialogProps {
  /** Class groups to choose from, with a label that names their year. */
  readonly groups: readonly { readonly group: ClassGroup; readonly label: string }[];
  readonly firstGroupId: string;
  readonly subjects: readonly Subject[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Gives several subjects to one class group at once, each with a teacher (NEX-791). */
export function AddOfferingsDialog({
  groups,
  firstGroupId,
  subjects,
  online,
  onClose,
}: AddOfferingsDialogProps) {
  const t = useText();
  const toast = useToast();
  const add = useAddSubjectOfferings();
  const [groupId, setGroupId] = useState(firstGroupId);
  const [rows, setRows] = useState<Readonly<Record<string, Row>>>({});
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const group = groups.find((row) => row.group.id === groupId)?.group;
  const taught = useSubjectOfferings(null, groupId);
  const teachers = useTeacherOptions(group?.institutionId, group?.academicYearId ?? null);
  const there = new Set(taught.data?.items.map((row) => row.subjectId));
  const free = subjects.filter(
    (row) => row.active && row.institutionId === group?.institutionId && !there.has(row.id),
  );
  const chosen = free.filter((row) => rows[row.id] !== undefined);
  const change = (id: string, next: Row | null) => {
    const rest = Object.fromEntries(Object.entries(rows).filter(([key]) => key !== id));
    setRows(next === null ? rest : { ...rest, [id]: next });
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    const parsed = SubjectOfferingsInputSchema.safeParse({
      classGroupId: groupId,
      offerings: chosen.map(({ id }) => {
        const { teacher, weekly } = rows[id]!;
        return {
          subjectId: id,
          periodId: null,
          staffProfileIds: teacher === "" ? [] : [teacher],
          weeklyPeriods: weekly.trim() === "" ? null : Number(weekly),
        };
      }),
    });
    if (!parsed.success) {
      const wrong = parsed.error.issues.map((issue) => chosen[Number(issue.path[1])]?.id ?? "");
      setInvalid(new Set(wrong));
      return;
    }
    setInvalid(new Set());
    try {
      await add.mutateAsync(parsed.data);
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      setAlert(refusedPath(error)?.conflict ? "m15.template.changed" : "m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={t("m15.offering.add")}
      description={t("m15.offering.addIntro")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={add.isPending}
          disabled={chosen.length === 0 || chosen.length > 40 || !taught.data}
          submitLabel={t("m15.offering.submit", { count: chosen.length })}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <FormAlert messageKey={alert} />
        <Select
          label={t("m15.offering.group")}
          required
          options={groups.map((row) => ({ value: row.group.id, label: row.label }))}
          value={groupId}
          onChange={(e) => {
            setGroupId(e.target.value);
            setRows({});
          }}
        />
        <fieldset className="space-y-3">
          <legend className="mb-2 text-body font-semibold text-text-primary">
            {t("m15.subjects.listTitle")}
          </legend>
          {taught.data && free.length === 0 && (
            <p className="text-body-sm text-text-secondary">{t("m15.offering.nothingLeft")}</p>
          )}
          {taught.data &&
            free.map((subject) => {
              const row = rows[subject.id];
              return (
                <div key={subject.id} className="space-y-3 border-b border-border-default pb-3">
                  <Checkbox
                    label={`${subject.name} (${subject.code})`}
                    checked={row !== undefined}
                    onCheckedChange={(checked) =>
                      change(subject.id, checked === true ? { teacher: "", weekly: "" } : null)
                    }
                  />
                  {row && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Select
                        label={t("m15.offering.teacherOf", { subject: subject.name })}
                        options={[{ value: "", label: t("m15.offering.noTeacher") }, ...teachers]}
                        value={row.teacher}
                        onChange={(e) => change(subject.id, { ...row, teacher: e.target.value })}
                      />
                      <Input
                        type="number"
                        numeric
                        min={0}
                        max={60}
                        step={1}
                        label={t("m15.offering.weeklyOf", { subject: subject.name })}
                        error={
                          invalid.has(subject.id) ? t("m15.offering.weeklyInvalid") : undefined
                        }
                        value={row.weekly}
                        onChange={(e) => change(subject.id, { ...row, weekly: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
        </fieldset>
      </form>
    </Modal>
  );
}
