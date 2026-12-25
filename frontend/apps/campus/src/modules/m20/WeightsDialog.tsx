import {
  WeightsInputSchema,
  type Assessment,
  type GradingScheme,
  type SubjectResult,
  type WeightsPreview,
} from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useLearners,
  usePeople,
  useSaveWeights,
  useWeightsPreview,
} from "@nexus/services";
import { Badge, Button, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { FormAlert, FormFooter } from "../m15/structureForm";
import type { SubjectChoice } from "./AssessmentDialog";
import { STATUS_LABELS } from "./labels";

const FORM = "m20-weights-form";

export interface WeightsDialogProps {
  readonly subjects: readonly SubjectChoice[];
  /** The subject shown first; else the first one with assessments. */
  readonly startWith: string | undefined;
  readonly assessments: readonly Assessment[];
  readonly schemes: readonly GradingScheme[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Changes the weights of a subject after showing what that does to each result (NEX-810). */
export function WeightsDialog(props: WeightsDialogProps) {
  const { subjects, startWith, assessments, schemes, online, onClose } = props;
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const preview = useWeightsPreview();
  const save = useSaveWeights();
  const learners = useLearners();
  const people = usePeople();
  const [offeringId, setOfferingId] = useState(
    startWith ?? assessments[0]?.subjectOfferingId ?? subjects[0]?.id ?? "",
  );
  const [schemeId, setSchemeId] = useState(schemes[0]?.id ?? "");
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const [seen, setSeen] = useState<WeightsPreview | null>(null);
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const rows = assessments.filter((row) => row.subjectOfferingId === offeringId);
  const textOf = (row: Assessment) => typed[row.id] ?? String(row.weightPercent);
  const input = WeightsInputSchema.safeParse({
    gradingSchemeId: schemeId || null,
    weights: rows.map((row) => ({
      assessmentId: row.id,
      weightPercent: textOf(row).trim() === "" ? Number.NaN : Number(textOf(row)),
    })),
  });
  const wrong = new Set(input.success ? [] : input.error.issues.map((issue) => issue.path[1]));
  const total = input.success
    ? input.data.weights.reduce((sum, row) => sum + row.weightPercent, 0)
    : null;
  const dirty = rows.some((row) => Number(textOf(row)) !== row.weightPercent);

  function change(act: () => void) {
    act();
    setSeen(null);
    setAlert(null);
  }
  const failed = (error: unknown) =>
    setAlert(
      error instanceof ApiRequestError && error.status === 403
        ? "m20.weights.headOnly"
        : error instanceof ApiRequestError && error.status === 409
          ? "m20.weights.changedSince"
          : "m15.write.saveFailed",
    );

  async function show() {
    if (!input.success) return;
    setAlert(null);
    try {
      setSeen(await preview.mutateAsync({ offeringId, input: input.data }));
    } catch (error) {
      failed(error);
    }
  }
  async function submit() {
    if (!input.success || !seen) return;
    setAlert(null);
    try {
      await save.mutateAsync({ offeringId, input: { ...input.data, changed: seen.changed } });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      setSeen(null);
      failed(error);
    }
  }

  const nameOf = (learnerId: string, roll: string | null) => {
    const personId = learners.data?.items.find((row) => row.id === learnerId)?.personId;
    const person = people.data?.items.find((row) => row.id === personId);
    return (
      person?.preferredName ??
      person?.legalName ??
      (roll === null ? t("m20.markSheet.unnumbered") : t("m20.markSheet.learner", { roll }))
    );
  };
  const result = ({ percent, grade, incomplete }: SubjectResult) =>
    percent === null
      ? t("m20.markSheet.noPercent")
      : [
          t("m20.markSheet.percent", { value: formatNumber(percent, local) }),
          ...(grade === null ? [] : [grade]),
          ...(incomplete ? [t("m20.weights.incomplete")] : []),
        ].join(" · ");

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={t("m20.weights.title")}
      description={t("m20.weights.intro")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={save.isPending}
          disabled={!seen || !dirty}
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("m20.setup.subject")}
            value={offeringId}
            options={subjects.map((row) => ({ value: row.id, label: row.name }))}
            onChange={(event) => change(() => setOfferingId(event.target.value))}
          />
          <Select
            label={t("m20.weights.scheme")}
            value={schemeId}
            options={[
              { value: "", label: t("m20.weights.noScheme") },
              ...schemes.map((row) => ({ value: row.id, label: row.name })),
            ]}
            onChange={(event) => change(() => setSchemeId(event.target.value))}
          />
        </div>
        {rows.length === 0 && <p>{t("m20.weights.none")}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {rows.map((row, index) => (
            <Input
              key={row.id}
              numeric
              inputMode="decimal"
              label={row.name}
              description={t(STATUS_LABELS[row.status])}
              value={textOf(row)}
              error={wrong.has(index) ? t("m20.setup.percentInvalid") : undefined}
              onChange={(event) => {
                const { value } = event.target;
                change(() => setTyped({ ...typed, [row.id]: value }));
              }}
            />
          ))}
        </div>
        {total !== null && <p>{t("m20.weights.total", { total: formatNumber(total, local) })}</p>}
        <Button
          variant="secondary"
          disabled={!online || !input.success}
          loading={preview.isPending}
          onClick={() => void show()}
        >
          {t("m20.weights.preview")}
        </Button>
        {seen && (
          <section className="space-y-2" aria-live="polite">
            <p className="font-semibold">{t("m20.weights.changed", { count: seen.changed })}</p>
            <ul className="space-y-2">
              {seen.rows.map((row) => {
                const differs = JSON.stringify(row.before) !== JSON.stringify(row.after);
                return (
                  <li key={row.learnerId} className="rounded-md border border-border-default p-3">
                    <p className="flex flex-wrap items-center gap-2 font-semibold break-words">
                      {nameOf(row.learnerId, row.rollNumber)}
                      {differs && <Badge tone="warning">{t("m20.weights.differs")}</Badge>}
                    </p>
                    <p className="text-body-sm text-text-secondary">
                      {t("m20.weights.before", { result: result(row.before) })}
                    </p>
                    <p className="text-body-sm">
                      {t("m20.weights.after", { result: result(row.after) })}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </form>
    </Modal>
  );
}
