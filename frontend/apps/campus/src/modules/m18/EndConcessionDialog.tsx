import type { Concession } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useEndConcession } from "@nexus/services";
import { Input, Modal, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, FormFooter } from "../m15/structureForm";
import { defaultReceivedAtLocal } from "./PaymentsTab";

const FORM = "m18-end-concession-form";

export interface EndConcessionDialogProps {
  readonly concession: Concession;
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Sets the last day of a concession (NEX-806); the day can come earlier, never later. */
export function EndConcessionDialog({ concession, online, onClose }: EndConcessionDialogProps) {
  const t = useText();
  const toast = useToast();
  const end = useEndConcession();
  const { validFrom, validTo } = concession;
  const today = defaultReceivedAtLocal().slice(0, 10);
  const [day, setDay] = useState(today < validFrom ? validFrom : today);
  const [tried, setTried] = useState(false);
  const wrong = day === "" || day < validFrom || (validTo !== null && day > validTo);

  async function submit() {
    setTried(true);
    if (wrong) return;
    try {
      await end.mutateAsync({ id: concession.id, input: { validTo: day } });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch {
      // The alert of the form says it.
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("m18.concession.endTitle")}
      description={t("m18.concession.endHint")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={end.isPending}
          submitLabel={t("m18.concession.endTitle")}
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
        <FormAlert messageKey={end.isError ? "m15.write.saveFailed" : null} />
        <Input
          type="date"
          label={t("m18.concession.lastDay")}
          required
          min={validFrom}
          max={validTo ?? undefined}
          value={day}
          onChange={(event) => setDay(event.target.value)}
          error={tried && wrong ? t("m18.concession.endInvalid") : undefined}
        />
      </form>
    </Modal>
  );
}
