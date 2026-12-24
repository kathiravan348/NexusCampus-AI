import type { Institution, Program, Subject } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddStructure } from "@nexus/services";
import { Checkbox, Modal, Select, useToast } from "@nexus/ui-core";
import { useState, type FormEvent, type ReactNode } from "react";
import { FormAlert, FormFooter, institutionOptions, refusedPath } from "./structureForm";
import { STRUCTURE_TEMPLATES } from "./templates";

const FORM = "m15-template-form";
/** Institutions that a starter template exists for. */
export const withTemplate = (institutions: readonly Institution[]) =>
  institutions.filter((row) => STRUCTURE_TEMPLATES[row.type] !== null);

export interface TemplateDialogProps {
  readonly institutions: readonly Institution[];
  readonly programs: readonly Program[];
  readonly subjects: readonly Subject[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds ready-made programs, year levels and subjects for the institution's type (NEX-789). */
export function TemplateDialog({
  institutions,
  programs,
  subjects,
  online,
  onClose,
}: TemplateDialogProps) {
  const t = useText();
  const toast = useToast();
  const add = useAddStructure();
  const choices = withTemplate(institutions);
  const [institutionId, setInstitutionId] = useState(choices[0]?.id ?? "");
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const type = choices.find((row) => row.id === institutionId)?.type;
  const template = type ? STRUCTURE_TEMPLATES[type] : null;
  const codesOf = (rows: readonly (Program | Subject)[]) =>
    new Set(
      rows
        .filter((row) => row.institutionId === institutionId)
        .map((row) => row.code.toLowerCase()),
    );
  const taken = { program: codesOf(programs), subject: codesOf(subjects) };
  const nameOf = (row: { nameKey: MessageKey; number?: number }) =>
    t(row.nameKey, row.number === undefined ? undefined : { number: row.number });
  const isThere = (list: "program" | "subject", code: string) =>
    taken[list].has(code.toLowerCase());
  const isChosen = (list: "program" | "subject", code: string) =>
    !isThere(list, code) && !left.has(`${list}:${code}`);

  const chosenPrograms = (template?.programs ?? []).filter((p) => isChosen("program", p.code));
  const chosenSubjects = (template?.subjects ?? []).filter((s) => isChosen("subject", s.code));
  const count = chosenPrograms.length + chosenSubjects.length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    try {
      await add.mutateAsync({
        institutionId,
        programs: chosenPrograms.map((row) => ({
          code: row.code,
          name: nameOf(row),
          kind: row.kind,
          durationYears: row.durationYears,
          levels: row.levels.map((level) => ({ code: level.code, name: nameOf(level) })),
        })),
        subjects: chosenSubjects.map((row) => ({
          code: row.code,
          name: nameOf(row),
          kind: row.kind,
          credits: null,
        })),
      });
      toast.show({ tone: "success", title: t("m15.template.added") });
      onClose();
    } catch (error) {
      setAlert(refusedPath(error)?.conflict ? "m15.template.changed" : "m15.write.saveFailed");
    }
  }

  const choice = (list: "program" | "subject", code: string, name: string, detail?: ReactNode) => {
    const there = isThere(list, code);
    return (
      <Checkbox
        key={code}
        label={`${name} (${code})`}
        description={there ? t("m15.template.exists") : detail}
        checked={isChosen(list, code)}
        disabled={there}
        onCheckedChange={(checked) => {
          const next = new Set(left);
          if (checked === true) next.delete(`${list}:${code}`);
          else next.add(`${list}:${code}`);
          setLeft(next);
        }}
      />
    );
  };

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={t("m15.template.open")}
      description={t("m15.template.intro")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={add.isPending}
          disabled={count === 0}
          submitLabel={t("m15.template.add", { count })}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} className="space-y-5">
        <FormAlert messageKey={alert} />
        {choices.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            options={institutionOptions(choices)}
            value={institutionId}
            onChange={(e) => {
              setInstitutionId(e.target.value);
              setLeft(new Set());
            }}
          />
        )}
        <fieldset className="space-y-3">
          <legend className="mb-2 text-body font-semibold text-text-primary">
            {t("m15.template.programs")}
          </legend>
          {template?.programs.map((row) =>
            choice("program", row.code, nameOf(row), row.levels.map(nameOf).join(" · ")),
          )}
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="mb-2 text-body font-semibold text-text-primary">
            {t("m15.subjects.listTitle")}
          </legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {template?.subjects.map((row) => choice("subject", row.code, nameOf(row)))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
