import type { OfferStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordOfferResponse, useSendOffer, useWithdrawOffer } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m47ErrorKey, useM47Permission } from "./actionError";

export const OFFER_TONE = {
  draft: "neutral",
  sent: "info",
  accepted: "success",
  declined: "danger",
  withdrawn: "warning",
} as const;

export interface OfferActionsProps {
  readonly offerId: string;
  readonly status: OfferStatus;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only controls for an employment offer: send (draft), record accepted / declined or
 * withdraw (sent). Hidden for terminal offers or without `m47.recruitment.manage` (D163).
 */
export function OfferActions({ offerId, status, onNotice }: OfferActionsProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.recruitment.manage");
  const sendOffer = useSendOffer();
  const recordResponse = useRecordOfferResponse();
  const withdrawOffer = useWithdrawOffer();
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [withdrawError, setWithdrawError] = useState<MessageKey | null>(null);

  if (!canManage || (status !== "draft" && status !== "sent")) return null;

  const busy = sendOffer.isPending || recordResponse.isPending || withdrawOffer.isPending;

  async function handleSend() {
    if (!online) {
      setError("m47.action.offline");
      return;
    }
    setError(null);
    try {
      await sendOffer.mutateAsync({ offerId });
      onNotice("m47.offer.sent");
    } catch (err) {
      setError(m47ErrorKey(err, "m47.offer.conflict"));
    }
  }

  async function handleResponse(next: "accepted" | "declined") {
    if (!online) {
      setError("m47.action.offline");
      return;
    }
    setError(null);
    try {
      await recordResponse.mutateAsync({ offerId, input: { status: next } });
      onNotice(next === "accepted" ? "m47.offer.accepted" : "m47.offer.declined");
    } catch (err) {
      setError(m47ErrorKey(err, "m47.offer.conflict"));
    }
  }

  async function handleWithdraw() {
    if (!online) {
      setWithdrawError("m47.action.offline");
      return;
    }
    setWithdrawError(null);
    try {
      await withdrawOffer.mutateAsync({ offerId });
      setWithdrawOpen(false);
      onNotice("m47.offer.withdrawn");
    } catch (err) {
      setWithdrawError(m47ErrorKey(err, "m47.offer.conflict"));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && (
          <Button
            variant="primary"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() => void handleSend()}
          >
            {sendOffer.isPending ? t("m47.action.saving") : t("m47.offer.send")}
          </Button>
        )}

        {status === "sent" && (
          <>
            <Button
              variant="primary"
              className="min-h-11"
              disabled={!online || busy}
              onClick={() => void handleResponse("accepted")}
            >
              {recordResponse.isPending ? t("m47.action.saving") : t("m47.offer.recordAccepted")}
            </Button>
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={!online || busy}
              onClick={() => void handleResponse("declined")}
            >
              {t("m47.offer.recordDeclined")}
            </Button>
            <Modal
              open={withdrawOpen}
              onOpenChange={(next) => {
                setWithdrawOpen(next);
                if (!next) setWithdrawError(null);
              }}
              trigger={
                <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
                  {t("m47.offer.withdraw")}
                </Button>
              }
              title={t("m47.offer.withdrawTitle")}
              description={t("m47.offer.withdrawConfirm")}
            >
              <div className="space-y-4">
                {!online && (
                  <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>
                )}
                {withdrawError && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {t(withdrawError)}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={withdrawOffer.isPending}
                    onClick={() => setWithdrawOpen(false)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    variant="danger"
                    className="min-h-11"
                    disabled={!online || withdrawOffer.isPending}
                    onClick={() => void handleWithdraw()}
                  >
                    {withdrawOffer.isPending
                      ? t("m47.action.saving")
                      : t("m47.offer.withdrawSubmit")}
                  </Button>
                </div>
              </div>
            </Modal>
          </>
        )}
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
