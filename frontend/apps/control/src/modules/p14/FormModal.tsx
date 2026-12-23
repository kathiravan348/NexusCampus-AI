import { useControlText } from "@nexus/i18n/control";
import { Button, Modal, useToast } from "@nexus/ui-core";
import type { ReactNode } from "react";

/** A dialog that saves one change to the public trust centre and says how it went. */
export function FormModal({
  title,
  description,
  ready,
  pending,
  onSave,
  onClose,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly ready: boolean;
  readonly pending: boolean;
  readonly onSave: () => Promise<unknown>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const t = useControlText();
  const toast = useToast();
  const save = async () => {
    try {
      await onSave();
      toast.show({ tone: "success", title: t("p14.pub.saved") });
      onClose();
    } catch {
      toast.show({ tone: "danger", title: t("p14.pub.failed") });
    }
  };
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      {...(description === undefined ? {} : { description })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!ready || pending} onClick={() => void save()}>
            {t("p14.pub.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">{children}</div>
    </Modal>
  );
}
