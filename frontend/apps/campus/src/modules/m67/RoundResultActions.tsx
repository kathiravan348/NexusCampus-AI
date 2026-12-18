import {
  RoundResultInputSchema,
  type PlacementApplication,
  type PlacementDrive,
  type RoundResultInput,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordRoundResult } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m67ErrorKey, useM67Permission } from "./actionError";

type Outcome = RoundResultInput["outcome"];

const NOTICE_BY_OUTCOME: Readonly<Record<Outcome, MessageKey>> = {
  shortlist: "m67.round.shortlistedNotice",
  advance: "m67.round.advancedNotice",
  selected: "m67.round.selectedNotice",
  not_selected: "m67.round.notSelectedNotice",
};

/**
 * Online-only round result controls for placement managers (`m67.placement.manage`).
 * Only allowed transitions for the application's status are shown; `not_selected` requires an
 * explicit confirmation noting that a person decides (D192 rule 7).
 */
export function RoundResultActions({
  application,
  drive,
  onNotice,
}: {
  readonly application: PlacementApplication;
  readonly drive: PlacementDrive | undefined;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const recordResult = useRecordRoundResult();
  const [confirmNotSelected, setConfirmNotSelected] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage) return null;
  if (
    application.status === "withdrawn" ||
    application.status === "selected" ||
    application.status === "not_selected"
  ) {
    return null;
  }

  const canAdvance =
    (application.status === "shortlisted" || application.status === "in_rounds") &&
    (drive === undefined || application.currentRound < drive.rounds.length);
  const canDecideFinal = application.status === "shortlisted" || application.status === "in_rounds";

  async function submitOutcome(outcome: Outcome) {
    if (!online) {
      setError("m67.action.offline");
      return;
    }
    const parsed = RoundResultInputSchema.safeParse({ outcome });
    if (!parsed.success) {
      setError("m67.action.invalid");
      return;
    }
    setError(null);
    try {
      await recordResult.mutateAsync({ applicationId: application.id, input: parsed.data });
      setConfirmNotSelected(false);
      onNotice(NOTICE_BY_OUTCOME[outcome]);
    } catch (err) {
      setError(m67ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {application.status === "applied" && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={!online || recordResult.isPending}
            onClick={() => void submitOutcome("shortlist")}
          >
            {t("m67.round.shortlist")}
          </Button>
        )}
        {canAdvance && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online || recordResult.isPending}
            onClick={() => void submitOutcome("advance")}
          >
            {t("m67.round.advance")}
          </Button>
        )}
        {canDecideFinal && (
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="min-h-11"
              disabled={!online || recordResult.isPending}
              onClick={() => void submitOutcome("selected")}
            >
              {t("m67.round.selected")}
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="min-h-11"
              disabled={!online || recordResult.isPending}
              onClick={() => {
                setError(null);
                setConfirmNotSelected(true);
              }}
            >
              {t("m67.round.notSelected")}
            </Button>
          </>
        )}
      </div>
      {error && !confirmNotSelected && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Modal
        open={confirmNotSelected}
        onOpenChange={(next) => {
          if (!next) {
            setConfirmNotSelected(false);
            setError(null);
          }
        }}
        title={t("m67.round.notSelectedTitle")}
        description={t("m67.round.notSelectedDescription")}
      >
        <div className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={recordResult.isPending}
              onClick={() => setConfirmNotSelected(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || recordResult.isPending}
              onClick={() => void submitOutcome("not_selected")}
            >
              {recordResult.isPending ? t("m67.action.saving") : t("m67.round.notSelectedConfirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
