import {
  MaintenanceCategorySchema,
  MaintenancePrioritySchema,
  MaintenanceTriageDecisionInputSchema,
  type MaintenanceAiTriage,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideTicketTriage } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { useFacilityWrite } from "./facilityWrite";

type Decision = "accepted" | "edited" | "rejected";

const LABEL: Record<Decision, MessageKey> = {
  accepted: "m59.triageAction.accept",
  edited: "m59.triageAction.edit",
  rejected: "m59.triageAction.reject",
};

/** A person decides a pending AI triage; it only changes category and priority (A-4, A-5). */
export function TriageDecision({ triage }: { readonly triage: MaintenanceAiTriage }) {
  const t = useText();
  const decide = useDecideTicketTriage();
  const { online, busy, error, setError, save } = useFacilityWrite();
  const [decision, setDecision] = useState<Decision | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function close() {
    setDecision(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision) return;
    const data = new FormData(event.currentTarget);
    const parsed = MaintenanceTriageDecisionInputSchema.safeParse({
      decision,
      finalCategory: decision === "edited" ? data.get("finalCategory") : null,
      finalPriority: decision === "edited" ? data.get("finalPriority") : null,
    });
    if (!parsed.success) {
      setError("m59.action.invalid");
      return;
    }
    void save(async () => {
      await decide.mutateAsync({ triageId: triage.id, input: parsed.data });
      close();
    });
  }

  return (
    <div className="space-y-2">
      <p className="text-body-sm text-text-secondary">{t("m59.triageAction.hint")}</p>
      <div className="flex flex-wrap gap-2">
        {(["accepted", "edited", "rejected"] as const).map((next) => (
          <Button
            key={next}
            variant={next === "accepted" ? "primary" : "secondary"}
            className="min-h-11"
            aria-haspopup="dialog"
            disabled={!online || busy}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              setError(null);
              setDecision(next);
            }}
          >
            {t(LABEL[next])}
          </Button>
        ))}
      </div>
      {!online && <p role="status">{t("m59.action.offline")}</p>}
      <Modal
        title={t(LABEL[decision ?? "accepted"])}
        open={decision !== null}
        onOpenChange={(next) => {
          if (next || busy) return;
          close();
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {decision === "edited" ? (
            <>
              <Select
                name="finalCategory"
                label={t("m59.ticket.category")}
                className="min-h-11"
                defaultValue={triage.suggestedCategory}
                options={MaintenanceCategorySchema.options.map((value) => ({
                  value,
                  label: t(`m59.category.${camel(value)}`),
                }))}
              />
              <Select
                name="finalPriority"
                label={t("m59.ticket.priority")}
                className="min-h-11"
                defaultValue={triage.suggestedPriority}
                options={MaintenancePrioritySchema.options.map((value) => ({
                  value,
                  label: t(`m59.priority.${camel(value)}`),
                }))}
              />
            </>
          ) : (
            <p className="text-body-sm text-text-secondary">{t("m59.triageAction.hint")}</p>
          )}
          {!online && <p role="status">{t("m59.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!online || busy}>
            {t("m59.action.confirm")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
