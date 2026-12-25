import type { ReportCard } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSaveReportCardRemarks } from "@nexus/services";
import { Modal, Textarea, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, FormFooter } from "../m15/structureForm";

const FORM = "m22-remarks-form";

export interface RemarksDialogProps {
  readonly card: ReportCard;
  readonly subjects: ReadonlyMap<string, string>;
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Remarks per subject and overall, while the card is a draft (NEX-813). */
export function RemarksDialog({ card, subjects, online, onClose }: RemarksDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveReportCardRemarks();
  const [remarks, setRemarks] = useState<ReadonlyMap<string, string>>(
    new Map(card.lines.map((line) => [line.subjectId, line.remark ?? ""])),
  );
  const [overall, setOverall] = useState(card.overallRemark ?? "");

  async function submit() {
    try {
      await save.mutateAsync({
        id: card.id,
        input: {
          lines: [...remarks].map(([subjectId, text]) => ({
            subjectId,
            remark: text.trim() || null,
          })),
          overallRemark: overall.trim() || null,
        },
      });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch {
      // The alert below says that it was not saved.
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={t("m22.remarks.title")}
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
        <FormAlert messageKey={save.isError ? "m15.write.saveFailed" : null} />
        {card.lines.map((line) => (
          <Textarea
            key={line.subjectId}
            label={subjects.get(line.subjectId) ?? t("m22.view.subject")}
            maxLength={300}
            rows={2}
            value={remarks.get(line.subjectId) ?? ""}
            onChange={(event) =>
              setRemarks(new Map(remarks).set(line.subjectId, event.target.value))
            }
          />
        ))}
        <Textarea
          label={t("m22.view.overall")}
          maxLength={1000}
          rows={3}
          value={overall}
          onChange={(event) => setOverall(event.target.value)}
        />
      </form>
    </Modal>
  );
}
