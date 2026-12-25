import type { ReportCard, ReportCardStatusInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useUpdateReportCardStatus } from "@nexus/services";
import { Button, Modal, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";

type Target = ReportCardStatusInput["status"];
const actions: Record<Target, MessageKey> = {
  draft: "m22.action.sendBack",
  approved: "m22.action.approve",
  published: "m22.action.publish",
  withdrawn: "m22.action.withdraw",
};
const confirmations: Record<Target, MessageKey> = {
  draft: "m22.confirm.sendBack",
  approved: "m22.confirm.approve",
  published: "m22.confirm.publish",
  withdrawn: "m22.confirm.withdraw",
};
const steps: Record<ReportCard["status"], readonly Target[]> = {
  draft: ["approved"],
  approved: ["published", "draft"],
  published: ["withdrawn"],
  withdrawn: [],
  superseded: [],
};

export function StatusDialog({ card }: { readonly card: ReportCard }) {
  const t = useText();
  const toast = useToast();
  const online = useOnline();
  const update = useUpdateReportCardStatus();
  const [target, setTarget] = useState<Target | null>(null);
  const next = steps[card.status];
  const possible = target !== null && next.includes(target);

  const errorStatus = update.error instanceof ApiRequestError ? update.error.status : null;

  function submit() {
    if (!target || !possible || !online || update.isPending) return;
    update.mutate(
      { id: card.id, status: target },
      {
        onSuccess: () => {
          setTarget(null);
          toast.show({ tone: "success", title: t("m22.action.saved") });
        },
      },
    );
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {next.map((status, index) => (
          <Button
            key={status}
            className="min-h-11"
            variant={index === 0 && status !== "withdrawn" ? "primary" : "secondary"}
            disabled={!online}
            onClick={() => {
              update.reset();
              setTarget(status);
            }}
          >
            {t(actions[status])}
          </Button>
        ))}
      </div>
      {next.length > 0 && !online && <p role="status">{t("common.offline")}</p>}
      {target && (
        <Modal
          open
          title={t(actions[target])}
          onOpenChange={(open) => {
            if (!open && !update.isPending) setTarget(null);
          }}
          footer={
            <>
              <Button
                className="min-h-11"
                variant="secondary"
                disabled={update.isPending}
                onClick={() => setTarget(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                className="min-h-11"
                disabled={!online || !possible}
                loading={update.isPending}
                onClick={submit}
              >
                {t(actions[target])}
              </Button>
            </>
          }
        >
          <p>{t(confirmations[target])}</p>
          {update.isError && (
            <p role="alert">
              {t(
                errorStatus === 403
                  ? "common.shell.forbiddenTitle"
                  : errorStatus === 409
                    ? "m22.action.conflict"
                    : "m22.action.failed",
              )}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
