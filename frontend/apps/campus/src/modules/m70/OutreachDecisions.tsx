import {
  AppealDraftDecisionInputSchema,
  DonorSegmentDecisionInputSchema,
  type AppealDraft,
  type DonorSegment,
} from "@nexus/contracts";
import { useDecideAppealDraft, useDecideDonorSegment } from "@nexus/services";
import { useM70Permission } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

export function SegmentDecisions({ segment }: { segment: DonorSegment }) {
  const decide = useDecideDonorSegment();
  const allowed = useM70Permission("m70.donation.manage");
  if (!allowed || segment.decision !== "pending") return null;

  return (
    <div className="flex flex-wrap gap-2">
      {(["accepted", "dismissed"] as const).map((decision) => (
        <WriteDialog
          key={decision}
          permission="m70.donation.manage"
          label={decision === "accepted" ? "m70.action.accept" : "m70.action.dismiss"}
        >
          {(close) => (
            <WriteForm
              close={close}
              note="m70.action.sendsNothing"
              submitKey="m70.action.confirm"
              conflict={decision === "accepted" ? "m70.action.consentConflict" : undefined}
              parse={() => DonorSegmentDecisionInputSchema.safeParse({ decision })}
              save={(input) => decide.mutateAsync({ segmentId: segment.id, input })}
            />
          )}
        </WriteDialog>
      ))}
    </div>
  );
}

export function DraftDecisions({ draft }: { draft: AppealDraft }) {
  const decide = useDecideAppealDraft();
  const allowed = useM70Permission("m70.donation.manage");
  if (!allowed || draft.decision !== "pending") return null;

  return (
    <div className="flex flex-wrap gap-2">
      {(["accepted", "edited", "rejected"] as const).map((decision) => (
        <WriteDialog
          key={decision}
          permission="m70.donation.manage"
          label={
            decision === "accepted"
              ? "m70.action.accept"
              : decision === "edited"
                ? "m70.action.editAccept"
                : "m70.action.reject"
          }
        >
          {(close) => (
            <WriteForm
              close={close}
              note="m70.action.sendsNothing"
              submitKey="m70.action.confirm"
              fields={
                decision === "edited"
                  ? [
                      { name: "subject", label: "m70.field.subject", initial: draft.subject },
                      {
                        name: "body",
                        label: "m70.field.body",
                        type: "textarea",
                        initial: draft.body,
                      },
                    ]
                  : []
              }
              parse={(values) =>
                AppealDraftDecisionInputSchema.safeParse(
                  decision === "edited"
                    ? { decision, subject: values["subject"], body: values["body"] }
                    : { decision },
                )
              }
              save={(input) => decide.mutateAsync({ draftId: draft.id, input })}
            />
          )}
        </WriteDialog>
      ))}
    </div>
  );
}
