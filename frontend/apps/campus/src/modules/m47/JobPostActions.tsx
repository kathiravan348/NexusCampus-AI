import type { JobPostStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCloseJobPost, usePublishJobPost } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m47ErrorKey, useM47Permission } from "./actionError";

export interface JobPostActionsProps {
  readonly jobPostId: string;
  readonly status: JobPostStatus;
  readonly aiDrafted: boolean;
  readonly describedBy?: string;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only controls to publish a draft job post or close a published post, each with a
 * confirmation dialog. Hidden without `m47.recruitment.manage` (D163).
 */
export function JobPostActions({
  jobPostId,
  status,
  aiDrafted,
  describedBy,
  onNotice,
}: JobPostActionsProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.recruitment.manage");
  const publish = usePublishJobPost();
  const close = useCloseJobPost();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || status === "closed") return null;

  const isDraft = status === "draft";
  const pending = isDraft ? publish.isPending : close.isPending;

  async function handleConfirm() {
    if (!online) {
      setError("m47.action.offline");
      return;
    }
    setError(null);
    try {
      if (isDraft) {
        await publish.mutateAsync({ jobPostId });
        setOpen(false);
        onNotice("m47.job.published");
      } else {
        await close.mutateAsync({ jobPostId });
        setOpen(false);
        onNotice("m47.job.closed");
      }
    } catch (err) {
      setError(m47ErrorKey(err, "m47.job.conflict"));
    }
  }

  return (
    <div className="space-y-1">
      <Modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setError(null);
        }}
        trigger={
          <Button
            variant={isDraft ? "primary" : "secondary"}
            className="min-h-11 shrink-0"
            disabled={!online}
            {...(describedBy ? { "aria-describedby": describedBy } : {})}
          >
            {t(isDraft ? "m47.job.publish" : "m47.job.close")}
          </Button>
        }
        title={t(isDraft ? "m47.job.publishTitle" : "m47.job.closeTitle")}
        description={t(
          isDraft
            ? aiDrafted
              ? "m47.job.publishConfirmAi"
              : "m47.job.publishConfirm"
            : "m47.job.closeConfirm",
        )}
      >
        <div className="space-y-4">
          {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant={isDraft ? "primary" : "danger"}
              className="min-h-11"
              disabled={!online || pending}
              onClick={() => void handleConfirm()}
            >
              {pending
                ? t("m47.action.saving")
                : t(isDraft ? "m47.job.publishSubmit" : "m47.job.closeSubmit")}
            </Button>
          </div>
        </div>
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
    </div>
  );
}
