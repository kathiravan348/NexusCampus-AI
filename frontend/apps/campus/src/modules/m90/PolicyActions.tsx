import { PolicyVersionApproveInputSchema, type PolicyVersion } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useApprovePolicyVersion, useGovernanceBodies } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import type { FormEvent, RefObject } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM90Action, useM90Dialog } from "./actionError";

export function PolicyActions({
  version,
  online,
  canApprove,
  canReadBodies,
  acknowledge,
  focusTarget,
}: {
  readonly version: PolicyVersion;
  readonly online: boolean;
  readonly canApprove: boolean;
  readonly canReadBodies: boolean;
  readonly acknowledge: (() => Promise<boolean>) | undefined;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const approve = useApprovePolicyVersion();
  const approval = useM90Action(true, online);
  const ack = useM90Action(false, online);
  const { dialog, open, close } = useM90Dialog<"approve">(approval, focusTarget);
  const disabled = !online || approval.busy;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (version.status !== "draft" || !canApprove) return;
    const form = new FormData(event.currentTarget);
    const parsed = PolicyVersionApproveInputSchema.safeParse({
      effectiveFrom: form.get("effectiveFrom"),
      nextReviewOn: form.get("nextReviewOn") || null,
      approvingBodyId: form.get("approvingBodyId") || null,
    });
    if (!parsed.success) {
      approval.setError("m90.policy.approvalInvalid");
      return;
    }
    const saved = await approval.run(async () => {
      await approve.mutateAsync({ versionId: version.id, input: parsed.data });
      return "m90.policy.versionApproved";
    });
    if (saved) close();
  }

  return (
    <div className="space-y-2">
      {canApprove && version.status === "draft" && (
        <Button
          className="min-h-11"
          disabled={disabled}
          aria-describedby={online ? undefined : "m90-offline"}
          onClick={(event) => open("approve", event.currentTarget)}
        >
          {t("m90.policy.approve")}
        </Button>
      )}
      {acknowledge && (
        <Button
          className="min-h-11"
          disabled={ack.busy}
          onClick={() => {
            void ack
              .run(async () =>
                (await acknowledge()) ? "m90.policy.queued" : "m90.policy.acknowledged",
              )
              .then((saved) => {
                if (saved) focusTarget.current?.focus();
              });
          }}
        >
          {t("m90.policy.acknowledge")}
        </Button>
      )}
      <Modal
        open={dialog !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) close(true);
        }}
        title={t("m90.policy.approve")}
        description={t("m90.policy.approveDescription")}
      >
        <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
          <fieldset className="min-w-0 space-y-3" disabled={disabled}>
            <Input
              name="effectiveFrom"
              type="date"
              className="min-h-11"
              label={t("m90.policy.effectiveField")}
              required
            />
            <Input
              name="nextReviewOn"
              type="date"
              className="min-h-11"
              label={t("m90.policy.reviewField")}
            />
            {dialog && canReadBodies && <ApprovingBody />}
          </fieldset>
          {approval.error && <p role="alert">{t(approval.error)}</p>}
          {!online && <p>{t("m90.action.offline")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={approval.busy}
              onClick={() => close(true)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={disabled}>
              {t("m90.action.confirm")}
            </Button>
          </div>
        </form>
      </Modal>
      {ack.error && <p role="alert">{t(ack.error)}</p>}
      <p role="status" className="empty:sr-only">
        {approval.status && t(approval.status)}
      </p>
    </div>
  );
}

function ApprovingBody() {
  const t = useText();
  const bodies = useGovernanceBodies();
  if (!bodies.data) return <TimeQueryState query={bodies} />;
  return (
    <Select
      name="approvingBodyId"
      className="min-h-11"
      label={t("m90.policy.approvingBody")}
      options={[
        { value: "", label: t("m90.policy.noApprovingBody") },
        ...bodies.data.items.map(({ id, name }) => ({ value: id, label: name })),
      ]}
    />
  );
}
