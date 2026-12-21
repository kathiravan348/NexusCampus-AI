import type { CampusCard } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useBlockCard, useReportCardLost } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m56ErrorKey, useM56Permission } from "./actionError";
import { IssueCardDialog } from "./IssueCardDialog";

/**
 * Online-only campus card actions (M56):
 * - "Report lost" on an `active` card for `m56.wallet.read` holders/guardians and `m56.wallet.manage`.
 * - "Block card" on an `active` or `lost` card only with `m56.wallet.manage`.
 * No unblock or delete control.
 */
export function CardActions({
  card,
  onNotice,
}: {
  readonly card: CampusCard;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canRead = useM56Permission("m56.wallet.read");
  const canManage = useM56Permission("m56.wallet.manage");
  const reportLost = useReportCardLost();
  const blockCard = useBlockCard();
  const [dialog, setDialog] = useState<"lost" | "block" | null>(null);
  const [actionError, setActionError] = useState<MessageKey | null>(null);

  const showReportLost = card.status === "active" && (canManage || canRead);
  const showBlock = (card.status === "active" || card.status === "lost") && canManage;
  const showReplace = (card.status === "lost" || card.status === "blocked") && canManage;

  if (!showReportLost && !showBlock && !showReplace) return null;

  const busy = reportLost.isPending || blockCard.isPending;

  async function run(action: "lost" | "block") {
    if (!online) {
      setActionError("m56.action.offline");
      return;
    }
    setActionError(null);
    try {
      if (action === "lost") {
        await reportLost.mutateAsync({ cardId: card.id });
        setDialog(null);
        onNotice("m56.card.reportedLost");
      } else {
        await blockCard.mutateAsync({ cardId: card.id });
        setDialog(null);
        onNotice("m56.card.blocked");
      }
    } catch (err) {
      setActionError(m56ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {showReportLost && (
          <Modal
            open={dialog === "lost"}
            onOpenChange={(open) => {
              setDialog(open ? "lost" : null);
              if (!open) setActionError(null);
            }}
            trigger={
              <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
                {t("m56.card.reportLost.open")}
              </Button>
            }
            title={t("m56.card.reportLost.title")}
            description={t("m56.card.reportLost.confirm")}
          >
            {dialog === "lost" && (
              <div className="space-y-4">
                {!online && (
                  <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>
                )}
                {actionError && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {t(actionError)}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => setDialog(null)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    className="min-h-11"
                    disabled={!online || busy}
                    onClick={() => void run("lost")}
                  >
                    {reportLost.isPending
                      ? t("m56.action.saving")
                      : t("m56.card.reportLost.submit")}
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        )}
        {showBlock && (
          <Modal
            open={dialog === "block"}
            onOpenChange={(open) => {
              setDialog(open ? "block" : null);
              if (!open) setActionError(null);
            }}
            trigger={
              <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
                {t("m56.card.block.open")}
              </Button>
            }
            title={t("m56.card.block.title")}
            description={t("m56.card.block.confirm")}
          >
            {dialog === "block" && (
              <div className="space-y-4">
                {!online && (
                  <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>
                )}
                {actionError && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {t(actionError)}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => setDialog(null)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    className="min-h-11"
                    disabled={!online || busy}
                    onClick={() => void run("block")}
                  >
                    {blockCard.isPending ? t("m56.action.saving") : t("m56.card.block.submit")}
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        )}
        {showReplace && <IssueCardDialog mode="replace" cardId={card.id} onNotice={onNotice} />}
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
    </div>
  );
}
