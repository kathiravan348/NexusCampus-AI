import {
  AccreditationSectionInputSchema,
  type AccreditationCriterion,
  type AccreditationSelfStudyReport,
  type AccreditationSelfStudySection,
  type AccreditationSelfStudyStatusInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useReviewSelfStudySection,
  useSaveSelfStudySection,
  useSetSelfStudyStatus,
} from "@nexus/services";
import { Button, Modal, Select, Textarea } from "@nexus/ui-core";
import { useId, useState, type FormEvent, type RefObject } from "react";
import { useAccreditationDialog } from "./actionError";

const statusUpdate = {
  send: "in_review",
  return: "drafting",
  approve: "approved",
} as const satisfies Record<string, AccreditationSelfStudyStatusInput["status"]>;
type Command = keyof typeof statusUpdate | "add" | "edit" | "review";

export function SelfStudyActions({
  report,
  section,
  available = [],
  online,
  focusTarget,
}: {
  readonly report: AccreditationSelfStudyReport;
  readonly section?: AccreditationSelfStudySection;
  readonly available?: readonly AccreditationCriterion[];
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const saveSection = useSaveSelfStudySection();
  const reviewSection = useReviewSelfStudySection();
  const setStatus = useSetSelfStudyStatus();
  const action = useAccreditationDialog<Command>(online, focusTarget);
  const [criterionId, setCriterionId] = useState("");
  const [invalidBody, setInvalidBody] = useState(false);
  const approvalHint = useId();
  const blocked = report.sections.some((row) => row.aiDrafted && !row.reviewedAt);
  const drafting = report.status === "drafting";
  const inReview = report.status === "in_review";
  const disabled = !online || action.busy;
  const commands: Command[] = [];
  if (section) {
    if (drafting) commands.push("edit");
    if ((drafting || inReview) && !section.reviewedAt) commands.push("review");
  } else {
    if (drafting && available.length > 0) commands.push("add");
    if (drafting) commands.push("send");
    if (inReview) commands.push("return", "approve");
  }
  const command = action.kind;
  const writing = command === "edit" || command === "add";
  const needsReview = commands.includes("approve") && blocked;
  const offlineHint = online ? undefined : "m72-offline";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!command || !commands.includes(command) || disabled) return;
    const reportId = report.id;
    if (command === "add" || command === "edit") {
      const id = command === "edit" ? section?.criterionId : criterionId;
      if (!id || (command === "add" && !available.some((row) => row.id === id))) return;
      const input = AccreditationSectionInputSchema.safeParse({
        criterionId: id,
        body: new FormData(event.currentTarget).get("body"),
      });
      if (!input.success) {
        setInvalidBody(true);
        event.currentTarget.querySelector("textarea")?.focus();
        return;
      }
      void action.save(
        () => saveSection.mutateAsync({ reportId, input: input.data }),
        "m72.action.sectionSaved",
      );
      return;
    }
    if (command === "review") {
      if (section) {
        void action.save(
          () =>
            reviewSection.mutateAsync({ reportId, input: { criterionId: section.criterionId } }),
          "m72.action.sectionReviewed",
        );
      }
      return;
    }
    if (command === "approve" && blocked) return;
    void action.save(
      () => setStatus.mutateAsync({ reportId, input: { status: statusUpdate[command] } }),
      "m72.action.reportUpdated",
    );
  }

  return (
    <div className="space-y-2">
      {commands.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {commands.map((choice) => (
            <Button
              key={choice}
              className="min-h-11"
              variant="secondary"
              disabled={disabled || (choice === "approve" && blocked)}
              aria-describedby={
                choice === "approve" && needsReview
                  ? [offlineHint, approvalHint].filter(Boolean).join(" ")
                  : offlineHint
              }
              onClick={(event) => {
                setCriterionId("");
                setInvalidBody(false);
                action.open(choice, event.currentTarget);
              }}
            >
              {t(`m72.report.${choice}`)}
            </Button>
          ))}
        </div>
      )}
      {needsReview && (
        <p id={approvalHint} className="text-body-sm text-text-secondary">
          {t("m72.report.reviewFirst")}
        </p>
      )}
      <Modal
        className="[&>div:first-child>button]:size-11"
        open={command !== null}
        onOpenChange={(open) => {
          if (!open) action.close();
        }}
        title={t(`m72.report.${command ?? "edit"}`)}
        description={t(`m72.report.${command ?? "edit"}Description`)}
      >
        <form noValidate className="space-y-3" onSubmit={save}>
          {!online && <p role="status">{t("m72.action.offline")}</p>}
          {writing && (
            <fieldset className="min-w-0 space-y-3" disabled={disabled}>
              {command === "add" && (
                <Select
                  label={t("m72.report.criterion")}
                  className="min-h-11"
                  value={criterionId}
                  options={[
                    { value: "", label: t("m72.report.chooseCriterion") },
                    ...available.map(({ id, code, title }) => ({
                      value: id,
                      label: t("m72.framework.criterionLabel", { code, title }),
                    })),
                  ]}
                  onChange={(event) => setCriterionId(event.target.value)}
                />
              )}
              <Textarea
                name="body"
                label={t("m72.report.body")}
                className="min-h-11"
                defaultValue={section?.body}
                required
                maxLength={20000}
                error={invalidBody ? t("m72.report.bodyError") : undefined}
                onChange={() => setInvalidBody(false)}
              />
            </fieldset>
          )}
          {action.error && (
            <p role="alert" className="text-danger-text">
              {t(action.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="min-h-11"
              variant="secondary"
              disabled={action.busy}
              onClick={action.close}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="min-h-11"
              aria-describedby={offlineHint}
              disabled={
                disabled ||
                (command === "add" && !criterionId) ||
                (command === "approve" && blocked)
              }
            >
              {t(writing ? "common.save" : "m72.action.confirm")}
            </Button>
          </div>
        </form>
      </Modal>
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}
