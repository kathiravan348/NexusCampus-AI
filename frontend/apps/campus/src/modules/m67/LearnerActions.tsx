import {
  PlacementOfferResponseInputSchema,
  ResumeReviewRequestInputSchema,
  type PlacementApplication,
  type PlacementOffer,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRequestResumeReview, useRespondToOffer, useWithdrawApplication } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m67ErrorKey, useHasLearnerRole, useM67Permission } from "./actionError";

/**
 * Learner self-service guard (deny by default): requires `m67.application.submit`, an active
 * learner role profile, and non-manager view so rows shown are strictly server-scoped to the
 * viewer's own learner profile (also re-verified by the server on every write).
 */
function useCanActAsOwnLearner(): boolean {
  const canSubmit = useM67Permission("m67.application.submit");
  const hasLearner = useHasLearnerRole();
  const canManage = useM67Permission("m67.placement.manage");
  return canSubmit && hasLearner && !canManage;
}

function ActionFooter({
  online,
  pending,
  variant,
  submitType,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  readonly online: boolean;
  readonly pending: boolean;
  readonly variant: "primary" | "danger";
  readonly submitType?: "submit" | "button";
  readonly confirmLabel: MessageKey;
  readonly onCancel: () => void;
  readonly onConfirm?: () => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={pending}
        onClick={onCancel}
      >
        {t("common.cancel")}
      </Button>
      <Button
        type={submitType ?? "button"}
        variant={variant}
        className="min-h-11"
        disabled={!online || pending}
        {...(onConfirm ? { onClick: onConfirm } : {})}
      >
        {pending ? t("m67.action.saving") : t(confirmLabel)}
      </Button>
    </div>
  );
}

/** Online-only withdraw control on a learner's own active application (`m67.application.submit`). */
export function WithdrawApplicationAction({
  application,
  onNotice,
}: {
  readonly application: PlacementApplication;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canAct = useCanActAsOwnLearner();
  const withdraw = useWithdrawApplication();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (
    !canAct ||
    (application.status !== "applied" &&
      application.status !== "shortlisted" &&
      application.status !== "in_rounds")
  ) {
    return null;
  }

  async function handleConfirm() {
    if (!online) return setError("m67.action.offline");
    setError(null);
    try {
      await withdraw.mutateAsync({ applicationId: application.id });
      setOpen(false);
      onNotice("m67.application.withdrawnNotice");
    } catch (err) {
      setError(m67ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setError(null))}
      trigger={
        <Button type="button" variant="danger" size="sm" className="min-h-11" disabled={!online}>
          {t("m67.application.withdraw")}
        </Button>
      }
      title={t("m67.application.withdrawTitle")}
      description={t("m67.application.withdrawDescription")}
    >
      <div className="space-y-3">
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <ActionFooter
          online={online}
          pending={withdraw.isPending}
          variant="danger"
          confirmLabel="m67.application.withdraw"
          onCancel={() => setOpen(false)}
          onConfirm={() => void handleConfirm()}
        />
      </div>
    </Modal>
  );
}

/** Online-only Accept / Decline controls on a learner's own offered offer (`m67.application.submit`). */
export function RespondOfferActions({
  offer,
  onNotice,
}: {
  readonly offer: PlacementOffer;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canAct = useCanActAsOwnLearner();
  const respond = useRespondToOffer();
  const [confirm, setConfirm] = useState<"accepted" | "declined" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canAct || offer.status !== "offered") return null;

  async function handleConfirm() {
    if (!confirm) return;
    if (!online) return setError("m67.action.offline");
    const parsed = PlacementOfferResponseInputSchema.safeParse({ response: confirm });
    if (!parsed.success) return setError("m67.action.invalid");
    setError(null);
    try {
      await respond.mutateAsync({ offerId: offer.id, input: parsed.data });
      setConfirm(null);
      onNotice(confirm === "accepted" ? "m67.offer.acceptedNotice" : "m67.offer.declinedNotice");
    } catch (err) {
      setError(m67ErrorKey(err));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="min-h-11"
        disabled={!online}
        onClick={() => (setError(null), setConfirm("accepted"))}
      >
        {t("m67.offer.accept")}
      </Button>
      <Button
        type="button"
        variant="danger"
        size="sm"
        className="min-h-11"
        disabled={!online}
        onClick={() => (setError(null), setConfirm("declined"))}
      >
        {t("m67.offer.decline")}
      </Button>
      <Modal
        open={confirm !== null}
        onOpenChange={(next) => {
          if (!next) {
            setConfirm(null);
            setError(null);
          }
        }}
        title={t(confirm === "declined" ? "m67.offer.declineTitle" : "m67.offer.acceptTitle")}
        description={t(
          confirm === "declined" ? "m67.offer.declineDescription" : "m67.offer.acceptDescription",
        )}
      >
        <div className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <ActionFooter
            online={online}
            pending={respond.isPending}
            variant={confirm === "declined" ? "danger" : "primary"}
            confirmLabel={confirm === "declined" ? "m67.offer.decline" : "m67.offer.accept"}
            onCancel={() => setConfirm(null)}
            onConfirm={() => void handleConfirm()}
          />
        </div>
      </Modal>
    </div>
  );
}

/** Online-only request résumé review dialog for a learner (`m67.application.submit`). */
export function RequestResumeReviewDialog({
  applications,
  driveTitles,
  onNotice,
}: {
  readonly applications: readonly PlacementApplication[];
  readonly driveTitles: ReadonlyMap<string, string>;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canAct = useCanActAsOwnLearner();
  const requestReview = useRequestResumeReview();
  const [open, setOpen] = useState(false);
  const [applicationId, setApplicationId] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canAct) return null;

  const options = [
    { value: "", label: t("m67.ai.general") },
    ...applications.map((app) => ({
      value: app.id,
      label: driveTitles.get(app.driveId) ?? t("m67.common.unknownDrive"),
    })),
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m67.action.offline");
    const parsed = ResumeReviewRequestInputSchema.safeParse({
      applicationId: applicationId || null,
    });
    if (!parsed.success) return setError("m67.action.invalid");
    setError(null);
    try {
      await requestReview.mutateAsync(parsed.data);
      setOpen(false);
      setApplicationId("");
      onNotice("m67.ai.resumeReviewRequestedNotice");
    } catch (err) {
      setError(m67ErrorKey(err, { conflictKey: "m67.ai.resumeReviewLimit" }));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setError(null))}
      trigger={
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m67.ai.requestResumeReview")}
        </Button>
      }
      title={t("m67.ai.requestResumeReviewTitle")}
      description={t("m67.ai.requestResumeReviewDescription")}
    >
      {open && (
        <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <Select
            label={t("m67.ai.form.application")}
            options={options}
            value={applicationId}
            className="min-h-11"
            onChange={(e) => setApplicationId(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <ActionFooter
            online={online}
            pending={requestReview.isPending}
            variant="primary"
            submitType="submit"
            confirmLabel="m67.ai.requestResumeReview"
            onCancel={() => setOpen(false)}
          />
        </form>
      )}
    </Modal>
  );
}
