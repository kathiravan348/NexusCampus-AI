import type { AcademicCalendar, ClassGroup, Institution } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCalendars, useCopyClassGroups } from "@nexus/services";
import { Checkbox, Modal, Select, useToast } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { FormAlert, FormFooter, institutionOptions, refusedPath } from "./structureForm";

const FORM = "m15-copy-form";

export interface CopyYearDialogProps {
  readonly institutions: readonly Institution[];
  readonly classGroups: readonly ClassGroup[];
  readonly online: boolean;
  readonly onClose: () => void;
  /** The year that now has the classes, so the list can show them. */
  readonly onCopied?: (yearId: string) => void;
}

/** The last year that has class groups, and the year after it. */
function defaultYears(years: readonly AcademicCalendar[], groups: readonly ClassGroup[]) {
  const used = years.filter((year) => groups.some((row) => row.academicYearId === year.id));
  const from = used.at(-1) ?? years[0];
  const to = years.find((year) => from !== undefined && year.startsOn > from.startsOn);
  return { from: from?.id ?? "", to: to?.id ?? "" };
}

/** Copies class groups, and if wanted their subjects, into another academic year (NEX-791). */
export function CopyYearDialog({
  institutions,
  classGroups,
  online,
  onClose,
  onCopied,
}: CopyYearDialogProps) {
  const t = useText();
  const toast = useToast();
  const copy = useCopyClassGroups();
  const [institutionId, setInstitutionId] = useState(institutions[0]?.id ?? "");
  const calendars = useCalendars(institutionId);
  const [chosen, setChosen] = useState<{ from?: string; to?: string }>({});
  /** Class groups that the user took out of the copy. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [withSubjects, setWithSubjects] = useState(true);
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const years = [...(calendars.data?.items ?? [])].sort((a, b) =>
    a.startsOn.localeCompare(b.startsOn),
  );
  const { from, to } = { ...defaultYears(years, classGroups), ...chosen };
  const codes = new Set(
    classGroups.filter((row) => row.academicYearId === to).map((row) => row.code.toLowerCase()),
  );
  const isThere = (row: ClassGroup) => codes.has(row.code.toLowerCase());
  const rows = classGroups
    .filter((row) => row.academicYearId === from)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const ids = rows.filter((row) => !isThere(row) && !left.has(row.id)).map((row) => row.id);
  const yearOptions = (except: string) =>
    years
      .filter((year) => year.id !== except)
      .map((year) => ({ value: year.id, label: year.academicYear }));
  const chooseYear = (next: { from?: string; to?: string }) => {
    setChosen({ from, to, ...next });
    setLeft(new Set());
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    try {
      await copy.mutateAsync({ academicYearId: to, classGroupIds: ids, withSubjects });
      toast.show({ tone: "success", title: t("m15.copy.done") });
      onCopied?.(to);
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
      title={t("m15.copy.open")}
      description={t("m15.copy.intro")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={copy.isPending}
          disabled={ids.length === 0 || to === "" || ids.length > 200}
          submitLabel={t("m15.copy.submit", { count: ids.length })}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} className="space-y-5">
        <FormAlert messageKey={alert} />
        {institutions.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            options={institutionOptions(institutions)}
            value={institutionId}
            onChange={(e) => {
              setInstitutionId(e.target.value);
              setChosen({});
              setLeft(new Set());
            }}
          />
        )}
        {calendars.data && years.length < 2 ? (
          <p className="text-body-sm text-text-secondary">{t("m15.copy.needsYear")}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label={t("m15.copy.from")}
                options={yearOptions(to)}
                value={from}
                onChange={(e) => chooseYear({ from: e.target.value })}
              />
              <Select
                label={t("m15.copy.to")}
                placeholder={t("common.selectOption")}
                options={yearOptions(from)}
                value={to}
                onChange={(e) => chooseYear({ to: e.target.value })}
              />
            </div>
            <fieldset className="space-y-3">
              <legend className="mb-2 text-body font-semibold text-text-primary">
                {t("m15.copy.groups")}
              </legend>
              {rows.length === 0 && (
                <p className="text-body-sm text-text-secondary">{t("m15.copy.empty")}</p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {rows.map((row) => (
                  <Checkbox
                    key={row.id}
                    label={`${row.name} (${row.code})`}
                    description={isThere(row) ? t("m15.copy.exists") : undefined}
                    checked={!isThere(row) && !left.has(row.id)}
                    disabled={isThere(row)}
                    onCheckedChange={(checked) => {
                      const next = new Set(left);
                      if (checked === true) next.delete(row.id);
                      else next.add(row.id);
                      setLeft(next);
                    }}
                  />
                ))}
              </div>
            </fieldset>
            <Checkbox
              label={t("m15.copy.withSubjects")}
              description={t("m15.copy.withSubjectsHint")}
              checked={withSubjects}
              onCheckedChange={(checked) => setWithSubjects(checked === true)}
            />
          </>
        )}
      </form>
    </Modal>
  );
}
