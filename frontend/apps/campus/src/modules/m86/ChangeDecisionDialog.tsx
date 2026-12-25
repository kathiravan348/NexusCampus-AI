import {
  PromotionActionSchema,
  type PromotionAction,
  type PromotionDecision,
  type RolloverRun,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useChangeDecision,
  useChangeDecisions,
  useClassGroups,
} from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useEffect, useState } from "react";

interface Props {
  readonly run: RolloverRun;
  /** One or many decisions of the run; none closes the dialog. */
  readonly decisions: readonly PromotionDecision[];
  readonly onClose: () => void;
  readonly online: boolean;
}

const needsTarget = (action: PromotionAction) => action === "promote" || action === "detain";

/** Changes the decision of one or many learners while the dry run is ready (M86, D84; online only). */
export function ChangeDecisionDialog({ run, decisions, onClose, online }: Props) {
  const t = useText();
  const groups = useClassGroups();
  const one = useChangeDecision(run.id);
  const many = useChangeDecisions(run.id);
  const decision = decisions[0];
  const [action, setAction] = useState<PromotionAction>("promote");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<"target" | "failed" | null>(null);

  useEffect(() => {
    if (!decision) return;
    setAction(decision.action);
    setTarget(decision.toClassGroupId ?? "");
    setError(null);
  }, [decision]);

  const targets = (groups.data?.items ?? []).filter(
    (row) => row.academicYearId === run.toAcademicYearId && row.institutionId === run.institutionId,
  );
  const submit = async () => {
    if (!decision) return;
    if (needsTarget(action) && !target) {
      setError("target");
      return;
    }
    try {
      const input = {
        action,
        toClassGroupId: needsTarget(action) ? target : null,
        reasonKey: null,
      };
      if (decisions.length === 1) await one.mutateAsync({ decisionId: decision.id, input });
      else await many.mutateAsync({ ...input, decisionIds: decisions.map((row) => row.id) });
      onClose();
    } catch (failure) {
      const targetRejected =
        failure instanceof ApiRequestError &&
        failure.error.details?.some((detail) => detail.path === "toClassGroupId");
      setError(targetRejected ? "target" : "failed");
    }
  };

  return (
    <Modal
      open={decision !== undefined}
      onOpenChange={(open) => !open && onClose()}
      title={
        decisions.length > 1
          ? t("m86.change.many", { count: decisions.length })
          : t("m86.change.title")
      }
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            loading={one.isPending || many.isPending}
            disabled={!online}
            onClick={() => void submit()}
          >
            {t("m86.change.submit")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error === "failed" && (
          <p
            role="alert"
            className="rounded-md border border-danger bg-danger-subtle px-3 py-2 text-body-sm font-medium text-danger-text"
          >
            {t("m86.actionFailed")}
          </p>
        )}
        <Select
          label={t("m86.decision.action")}
          required
          options={PromotionActionSchema.options.map((value) => ({
            value,
            label: t(`m86.action.${value}`),
          }))}
          value={action}
          onChange={(event) => {
            const next = PromotionActionSchema.safeParse(event.target.value);
            if (next.success) setAction(next.data);
          }}
        />
        {needsTarget(action) && (
          <Select
            label={t("m86.change.target")}
            required
            placeholder={t("common.selectOption")}
            options={targets.map((row) => ({ value: row.id, label: row.name }))}
            value={target}
            error={error === "target" ? t("m86.change.invalidTarget") : undefined}
            onChange={(event) => setTarget(event.target.value)}
          />
        )}
      </div>
    </Modal>
  );
}
