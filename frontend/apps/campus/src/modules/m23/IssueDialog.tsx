import {
  CertificateInputSchema,
  CertificateKindSchema,
  type CertificateKind,
  type Learner,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCalendars, useIssueCertificate, useLearnerEnrolments } from "@nexus/services";
import { Modal, Select, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "../m18/feeForm";

const FORM = "m23-issue-form";
const REFUSED: Readonly<Record<string, MessageKey>> = {
  "bonafide.learnerId": "m23.issue.hasLeft",
  "transfer.learnerId": "m23.issue.notLeft",
  "transfer.kind": "m23.issue.already",
  "completion.academicYearId": "m23.issue.notCompleted",
  "fee.academicYearId": "m23.issue.nothingPaid",
  "fee.kind": "m23.issue.sharedRefund",
};

export interface IssueDialogProps {
  readonly learners: readonly Learner[];
  readonly names: ReadonlyMap<string, string>;
  /** The learner chosen on the page, when there is one. */
  readonly learnerId: string;
  readonly online: boolean;
  readonly onIssued: (documentId: string) => void;
  readonly onClose: () => void;
}

/** Issues one certificate; the server reads the facts and keeps them with the document (NEX-814). */
export function IssueDialog(props: IssueDialogProps) {
  const { learners, names, online, onIssued, onClose } = props;
  const t = useText();
  const issue = useIssueCertificate();
  const [learnerId, setLearnerId] = useState(props.learnerId);
  const [kind, setKind] = useState<CertificateKind>("bonafide");
  const [year, setYear] = useState("");
  const [words, setWords] = useState({ purpose: "", conduct: "", reason: "" });
  const [problems, setProblems] = useState<ReadonlySet<string>>(new Set());
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const learner = learners.find((row) => row.id === learnerId);
  const placements = useLearnerEnrolments(learnerId || null).data?.items ?? [];
  const calendars = useCalendars(learner?.institutionId ?? null).data?.items ?? [];
  const years = calendars
    .filter((row) => placements.some((place) => place.academicYearId === row.id))
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  const academicYearId = years.some((row) => row.id === year) ? year : (years[0]?.id ?? "");
  const fields = [
    ...(kind === "character" || kind === "transfer" ? (["conduct"] as const) : []),
    ...(kind === "transfer" ? (["reason"] as const) : []),
    "purpose" as const,
  ];
  const errorOf = (field: string) => (problems.has(field) ? t("common.required") : undefined);

  async function submit() {
    const said = (field: keyof typeof words) =>
      fields.includes(field) ? words[field].trim() || null : null;
    const input = {
      learnerId,
      kind,
      academicYearId,
      purpose: said("purpose"),
      conduct: said("conduct"),
      reason: said("reason"),
    };
    const found = problemsOf(CertificateInputSchema, input);
    setProblems(found);
    setAlert(null);
    if (found.size > 0) {
      focusFirstProblem(FORM);
      return;
    }
    try {
      onIssued((await issue.mutateAsync(input)).id);
    } catch (error) {
      setAlert(REFUSED[`${kind}.${refusedPath(error)?.path}`] ?? "m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && !issue.isPending && onClose()}
      title={t("m23.issue.title")}
      description={t("m23.issue.hint")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={issue.isPending}
          submitLabel={t("m23.issue.submit")}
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
        <Select
          label={t("m23.filter.learner")}
          required
          value={learnerId}
          error={errorOf("learnerId")}
          options={[
            { value: "", label: t("m23.issue.choose") },
            ...learners.map((row) => ({
              value: row.id,
              label: `${names.get(row.id) ?? t("term.learner")} · ${row.learnerNumber}`,
            })),
          ]}
          onChange={(event) => setLearnerId(event.target.value)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label={t("m23.filter.kind")}
            value={kind}
            options={CertificateKindSchema.options.map((value) => ({
              value,
              label: t(`m23.kind.${value}`),
            }))}
            onChange={(event) => {
              setKind(CertificateKindSchema.parse(event.target.value));
              setProblems(new Set());
              setAlert(null);
            }}
          />
          <Select
            label={t("m23.paper.year")}
            required
            value={academicYearId}
            error={errorOf("academicYearId")}
            options={years.map((row) => ({ value: row.id, label: row.academicYear }))}
            onChange={(event) => setYear(event.target.value)}
          />
        </div>
        {fields.map((field) => (
          <Textarea
            key={field}
            label={t(`m23.paper.${field}`)}
            description={field === "purpose" ? t("m23.issue.purposeHint") : undefined}
            required={field !== "purpose"}
            maxLength={300}
            rows={2}
            value={words[field]}
            error={errorOf(field)}
            onChange={(event) => setWords({ ...words, [field]: event.target.value })}
          />
        ))}
      </form>
    </Modal>
  );
}
