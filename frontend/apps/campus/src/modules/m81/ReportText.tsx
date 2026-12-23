import {
  EsgReportTextInputSchema,
  type EsgCarbonReport,
  type EsgReportDraftSuggestion,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideEsgReportDraft, useWriteEsgReportText } from "@nexus/services";
import { Textarea } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { useMayPrepare } from "./UsageActions";

/** A person writes the text of a draft report. */
export function WriteText({
  report,
  action,
}: {
  readonly report: EsgCarbonReport;
  readonly action: OnlineAction;
}) {
  const t = useText();
  const write = useWriteEsgReportText();
  const [text, setText] = useState("");
  const input = EsgReportTextInputSchema.safeParse({ narrative: text.trim() || null }).data;
  return (
    <ConfirmButton
      action={action}
      label={t("m81.report.write")}
      confirmLabel={t("common.save")}
      title={t("m81.report.write")}
      description={t("m81.report.writeBody")}
      ready={input !== undefined}
      keepOnFailure
      onOpen={() => setText(report.narrative ?? "")}
      onConfirm={async () =>
        input !== undefined &&
        action.run(() => write.mutateAsync({ id: report.id, input }), "m81.action.saved")
      }
    >
      <div className="space-y-2">
        <Textarea
          label={t("m81.field.text")}
          dir="auto"
          rows={6}
          maxLength={4000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {action.result?.ok === false && <ActionResult action={action} />}
      </div>
    </ConfirmButton>
  );
}

/** A person's answer to an AI text. Accepting fills the draft report and never approves it (D216 rule 2). */
export function DecideText({
  row,
  report,
}: {
  readonly row: EsgReportDraftSuggestion;
  readonly report: EsgCarbonReport;
}) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecideEsgReportDraft();
  if (!useMayPrepare()) return null;
  const answer = (decision: "accepted" | "dismissed") => () =>
    action.run(() => decide.mutateAsync({ id: row.id, input: { decision } }), "m81.action.saved");
  return (
    <div className="space-y-2">
      {row.decision === "pending" && (
        <div className="flex flex-wrap gap-2">
          {report.status === "draft" && (
            <ConfirmButton
              action={action}
              label={t("m81.draft.accept")}
              title={t("m81.draft.acceptTitle")}
              description={t("m81.draft.acceptBody")}
              onConfirm={answer("accepted")}
            />
          )}
          <ConfirmButton
            action={action}
            label={t("m81.draft.dismiss")}
            title={t("m81.draft.dismissTitle")}
            description={t("m81.draft.dismissBody")}
            onConfirm={answer("dismissed")}
          />
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
