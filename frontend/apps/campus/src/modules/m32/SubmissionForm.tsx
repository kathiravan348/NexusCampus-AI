import type { Assignment } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAssignmentSubmissions, type useSaveSubmission } from "@nexus/services";
import { Button, Card, Input } from "@nexus/ui-core";
import { useEffect, useId, useState } from "react";
import { LastSynced } from "../../app/LastSynced";

import { submissionStatusKeys } from "./SubmissionList";

function isSecureLink(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

interface Props {
  assignment: Assignment;
  save: ReturnType<typeof useSaveSubmission>;
}

export function SubmissionForm({ assignment, save }: Props) {
  const t = useText();
  const id = useId();
  const submissions = useAssignmentSubmissions(assignment.id, true);
  const currentWrite = save.variables?.assignmentId === assignment.id;
  const [text, setText] = useState<string>();
  const [link, setLink] = useState<string>();
  const [previousClientId, setPreviousClientId] = useState<string>();
  const [clock, setClock] = useState(Date.now);
  const open = Date.parse(assignment.openAt);
  const due = Date.parse(assignment.dueAt);
  const cutoff = assignment.lateUntil ? Date.parse(assignment.lateUntil) : Infinity;
  useEffect(() => {
    const next = [open, due + 1, cutoff + 1].find((at) => at > clock);
    if (!next || !Number.isFinite(next)) return;
    const timer = window.setTimeout(
      () => setClock(Date.now()),
      Math.min(2147483647, Math.max(1, next - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [open, due, cutoff, clock]);

  if (!submissions.data)
    return <p role="status">{t(submissions.isError ? "common.error" : "common.loading")}</p>;
  const latest = [...submissions.data.items].sort((a, b) => b.attempt - a.attempt)[0];
  const allowsText = assignment.submissionKinds.includes("text");
  const allowsLink = assignment.submissionKinds.includes("link");
  const completed = latest?.status === "late" || latest?.status === "submitted";
  const pending = currentWrite && save.data?.queued ? save.variables : undefined;
  const delivered =
    latest &&
    pending &&
    latest.clientId !== previousClientId &&
    latest.text === pending.text &&
    latest.linkUrl === pending.linkUrl &&
    (pending.submit ? completed : latest.status === "draft");
  const queued = pending && !delivered ? pending : undefined;
  const answer = text ?? (queued ? queued.text : latest?.text) ?? "";
  const url = link ?? (queued ? queued.linkUrl : latest?.linkUrl) ?? "";
  const locked = assignment.status !== "published" || clock > cutoff || clock < open;
  const disabled = locked || completed || save.isPending || Boolean(queued?.submit);
  const hasAnswer = (allowsText && answer.trim() !== "") || (allowsLink && url.trim() !== "");
  const validLink = !allowsLink || !url.trim() || isSecureLink(url);

  function persist(submit: boolean) {
    if (disabled || !validLink || (submit && !hasAnswer)) return;
    setPreviousClientId(latest?.clientId);
    save.mutate({
      assignmentId: assignment.id,
      text: allowsText && answer.trim() ? answer : null,
      linkUrl: allowsLink && url.trim() ? url.trim() : null,
      submit,
    });
  }

  return (
    <Card headingAs="h3" title={t("m32.form.title")}>
      <div className="space-y-3">
        <LastSynced updatedAt={submissions.dataUpdatedAt} />
        {latest && <p role="status">{t(submissionStatusKeys[latest.status])}</p>}
        {locked ? (
          <p>
            {t(
              clock < open && assignment.status === "published"
                ? "m32.form.notOpen"
                : "m32.form.closed",
            )}
          </p>
        ) : (
          clock > due && !completed && <p>{t("m32.status.late")}</p>
        )}
        {allowsText && (
          <div>
            <label className="block text-label font-medium" htmlFor={id}>
              {t("m32.form.text")}
            </label>
            <textarea
              className="block min-h-28 w-full rounded-md border border-border-default bg-bg-surface p-2 text-text-primary"
              id={id}
              maxLength={20000}
              value={answer}
              readOnly={disabled}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        )}
        {allowsLink && (
          <Input
            type="url"
            label={t("m32.form.link")}
            value={url}
            readOnly={disabled}
            onChange={(e) => setLink(e.target.value)}
          />
        )}
        {!validLink && <p role="alert">{t("m32.form.https")}</p>}
        {assignment.submissionKinds.some((k) => k !== "text" && k !== "link") && (
          <p>{t("m32.form.upload")}</p>
        )}
        {(allowsText || allowsLink) && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={disabled || !validLink}
              onClick={() => persist(false)}
            >
              {t("m32.form.save")}
            </Button>
            <Button disabled={disabled || !validLink || !hasAnswer} onClick={() => persist(true)}>
              {t("m32.form.submit")}
            </Button>
          </div>
        )}
        {queued && <p role="status">{t("m32.form.queued")}</p>}
        {currentWrite && save.isError && <p role="alert">{t("m32.form.failed")}</p>}
      </div>
    </Card>
  );
}
