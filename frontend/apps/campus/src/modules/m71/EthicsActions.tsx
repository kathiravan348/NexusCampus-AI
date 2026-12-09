import {
  ResearchEthicsDecisionInputSchema,
  type ResearchEthicsApproval,
  type ResearchEthicsDecisionInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideResearchEthics, useSubmitResearchEthics } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useId, useState, type FormEvent, type RefObject } from "react";
import { camel } from "../m38/SupportPlanList";
import { formValue, useResearchDialog } from "./actionError";

type Decision = ResearchEthicsDecisionInput["decision"];
const decisions: readonly Decision[] = ["approved", "approved_with_conditions", "rejected"];
type Kind = "submit" | "decide";

export function EthicsActions({
  approval,
  online,
  focusTarget,
  canSubmit,
  canDecide,
}: {
  readonly approval: ResearchEthicsApproval;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
  readonly canSubmit: boolean;
  readonly canDecide: boolean;
}) {
  const t = useText();
  const submit = useSubmitResearchEthics();
  const decide = useDecideResearchEthics();
  const action = useResearchDialog<Kind>(online, focusTarget);
  const [decision, setDecision] = useState<Decision>("approved");
  const available =
    canSubmit && approval.status === "draft"
      ? "submit"
      : canDecide && approval.status === "submitted"
        ? "decide"
        : null;
  const blocked = !online || action.busy;
  const approvalId = approval.id;
  const errorId = useId();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.kind !== available) return;
    if (action.kind === "submit") {
      void action.save(() => submit.mutateAsync({ approvalId }), "m71.ethics.submitted");
      return;
    }
    if (action.kind !== "decide") return;
    const data = new FormData(event.currentTarget);
    const value = (field: string) => formValue(data, field);
    const conditions = decision === "approved_with_conditions" ? value("conditions") || null : null;
    const parsed = ResearchEthicsDecisionInputSchema.safeParse({
      decision,
      conditions,
      validFrom: decision !== "rejected" ? value("validFrom") || null : null,
      validUntil: decision !== "rejected" ? value("validUntil") || null : null,
    });
    if (!parsed.success) {
      action.setError(
        parsed.error.issues.some(({ path }) => path[0] === "conditions")
          ? "m71.ethics.conditionsInvalid"
          : "m71.ethics.validityInvalid",
      );
      return;
    }
    void action.save(
      () => decide.mutateAsync({ approvalId, input: parsed.data }),
      "m71.ethics.decisionRecorded",
    );
  }

  return (
    <div className="space-y-2">
      {available && (
        <Button
          className="min-h-11"
          disabled={blocked}
          aria-describedby={online ? undefined : "m71-offline"}
          onClick={(event) => {
            setDecision("approved");
            action.open(available, event.currentTarget);
          }}
        >
          {t(`m71.ethics.${available}`)}
        </Button>
      )}
      <div role="status" aria-live="polite">
        {action.status && t(action.status)}
      </div>
      <Modal
        open={action.kind !== null}
        onOpenChange={(open) => !open && action.close()}
        title={t(`m71.ethics.${action.kind ?? "submit"}`)}
        description={action.kind === "submit" ? t("m71.ethics.submitConfirm") : undefined}
      >
        <form className="space-y-3" noValidate onSubmit={save}>
          <fieldset className="min-w-0 space-y-3" disabled={blocked}>
            {action.kind === "decide" && (
              <>
                <Select
                  className="min-h-11"
                  name="decision"
                  label={t("m71.ethics.decision")}
                  value={decision}
                  onChange={(event) => {
                    const chosen = decisions.find((item) => item === event.target.value);
                    if (chosen) setDecision(chosen);
                  }}
                  options={decisions.map((value) => ({
                    value,
                    label: t(`m71.ethicsStatus.${camel(value)}`),
                  }))}
                />
                {decision === "approved_with_conditions" && (
                  <Textarea
                    name="conditions"
                    aria-invalid={action.error === "m71.ethics.conditionsInvalid"}
                    aria-describedby={
                      action.error === "m71.ethics.conditionsInvalid" ? errorId : undefined
                    }
                    label={t("m71.ethics.conditions")}
                    maxLength={1000}
                    required
                  />
                )}
                {decision !== "rejected" &&
                  (["validFrom", "validUntil"] as const).map((field) => (
                    <Input
                      className="min-h-11"
                      key={field}
                      name={field}
                      label={t(`m71.ethics.${field}`)}
                      type="date"
                      required
                    />
                  ))}
              </>
            )}
            <Button className="min-h-11" type="submit">
              {t("m71.action.confirm")}
            </Button>
          </fieldset>
          {!online && <p role="status">{t("m71.action.offline")}</p>}
          {action.error && (
            <p role="alert" id={errorId}>
              {t(action.error)}
            </p>
          )}
          <Button
            className="min-h-11"
            type="button"
            variant="secondary"
            disabled={action.busy}
            onClick={action.close}
          >
            {t("common.cancel")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
