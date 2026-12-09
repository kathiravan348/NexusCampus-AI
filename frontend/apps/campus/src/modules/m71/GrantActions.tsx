import {
  ResearchGrantInputSchema,
  ResearchGrantOutcomeInputSchema,
  ResearchGrantSubmitInputSchema,
  type ResearchGrant,
  type ResearchProject,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useDraftResearchGrant,
  useRecordResearchGrantOutcome,
  useSubmitResearchGrant,
  useTenant,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { majorToMinor } from "../m18/PaymentsTab";
import { formValue, useResearchDialog } from "./actionError";

type Kind = "draft" | "submission" | "outcome";

export function GrantActions({
  project,
  grant,
  online,
  focusTarget,
}: {
  readonly project: ResearchProject;
  readonly grant?: ResearchGrant;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const tenant = useTenant();
  const action = useResearchDialog<Kind>(online, focusTarget);
  const draft = useDraftResearchGrant();
  const submit = useSubmitResearchGrant();
  const record = useRecordResearchGrantOutcome();
  const clientId = useRef("");
  const errorId = useId();
  const [outcome, setOutcome] = useState<"awarded" | "declined">("awarded");
  const [currency, setCurrency] = useState("");
  const blocked = !online || action.busy;
  const canDraft = !grant && (project.status === "proposed" || project.status === "active");
  const available =
    grant?.status === "drafting"
      ? "submission"
      : grant?.status === "submitted"
        ? "outcome"
        : canDraft
          ? "draft"
          : null;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (field: string) => formValue(data, field);
    if (action.kind === "draft" && canDraft) {
      const parsed = ResearchGrantInputSchema.safeParse({
        clientId: clientId.current,
        projectId: project.id,
        sponsorName: value("sponsor"),
        currency,
        requestedAmount: majorToMinor(value("requested"), currency),
      });
      if (!parsed.success) return action.setError("m71.grant.draftInvalid");
      void action.save(() => draft.mutateAsync(parsed.data), "m71.grant.drafted");
    } else if (action.kind === "submission" && grant?.status === "drafting") {
      const parsed = ResearchGrantSubmitInputSchema.safeParse({
        sponsorReference: value("reference") || null,
      });
      if (!parsed.success) return action.setError("m71.grant.referenceInvalid");
      void action.save(
        () => submit.mutateAsync({ grantId: grant.id, input: parsed.data }),
        "m71.grant.submissionRecorded",
      );
    } else if (action.kind === "outcome" && grant?.status === "submitted") {
      const awarded = outcome === "awarded";
      const awardedAmount = awarded ? majorToMinor(value("awardedAmount"), grant.currency) : null;
      if (
        awardedAmount !== null &&
        (!Number.isSafeInteger(awardedAmount) ||
          awardedAmount < 1 ||
          awardedAmount > grant.requestedAmount)
      ) {
        action.setError("m71.grant.amountInvalid");
        return;
      }
      const parsed = ResearchGrantOutcomeInputSchema.safeParse({
        outcome,
        awardedAmount,
        awardedOn: awarded ? value("awardedOn") : null,
        startsOn: awarded ? value("startsOn") : null,
        endsOn: awarded ? value("endsOn") : null,
      });
      if (!parsed.success) return action.setError("m71.grant.outcomeInvalid");
      void action.save(
        () => record.mutateAsync({ grantId: grant.id, input: parsed.data }),
        "m71.grant.outcomeRecorded",
      );
    }
  }

  return (
    <div className="space-y-2">
      {available && (
        <Button
          className="min-h-11"
          disabled={blocked}
          aria-describedby={online ? undefined : "m71-offline"}
          onClick={(event) => {
            if (available === "draft") {
              clientId.current = globalThis.crypto.randomUUID();
              const institution = tenant.data?.institutions.find(
                ({ id }) => id === project.institutionId,
              );
              setCurrency(institution?.locale.currency ?? "");
            }
            if (available === "outcome") setOutcome("awarded");
            action.open(available, event.currentTarget);
          }}
        >
          {t(`m71.grant.${available}`)}
        </Button>
      )}
      <div role="status" aria-live="polite">
        {action.status && t(action.status)}
      </div>
      <Modal
        open={action.kind !== null}
        onOpenChange={(open) => !open && action.close()}
        title={t(`m71.grant.${action.kind ?? "draft"}`)}
        description={action.kind === "submission" ? t("m71.grant.submissionConfirm") : undefined}
      >
        <form className="space-y-3" noValidate onSubmit={save}>
          <fieldset className="min-w-0 space-y-3" disabled={blocked}>
            {action.kind === "draft" && (
              <>
                <Input
                  className="min-h-11"
                  name="sponsor"
                  label={t("m71.grant.sponsor")}
                  required
                />
                <Input
                  className="min-h-11"
                  name="currency"
                  label={t("m71.grant.currency")}
                  value={currency}
                  maxLength={3}
                  onChange={(event) => setCurrency(event.target.value.trim().toUpperCase())}
                  required
                />
                <Input
                  className="min-h-11"
                  name="requested"
                  label={t("m71.grant.requested")}
                  inputMode="decimal"
                  required
                />
              </>
            )}
            {action.kind === "submission" && (
              <Input
                className="min-h-11"
                name="reference"
                label={t("m71.grant.reference")}
                maxLength={100}
              />
            )}
            {action.kind === "outcome" && (
              <>
                <Select
                  className="min-h-11"
                  name="outcome"
                  label={t("m71.grant.outcomeField")}
                  value={outcome}
                  onChange={(event) =>
                    setOutcome(event.target.value === "declined" ? "declined" : "awarded")
                  }
                  options={[
                    { value: "awarded", label: t("m71.grantStatus.awarded") },
                    { value: "declined", label: t("m71.grantStatus.declined") },
                  ]}
                />
                {outcome === "awarded" && (
                  <>
                    <Input
                      className="min-h-11"
                      name="awardedAmount"
                      aria-invalid={action.error === "m71.grant.amountInvalid"}
                      aria-describedby={
                        action.error === "m71.grant.amountInvalid" ? errorId : undefined
                      }
                      label={t("m71.grant.awardedAmount")}
                      inputMode="decimal"
                      required
                    />
                    {(["awardedOn", "startsOn", "endsOn"] as const).map((field) => (
                      <Input
                        key={field}
                        className="min-h-11"
                        name={field}
                        label={t(`m71.grant.${field}`)}
                        type="date"
                        required
                      />
                    ))}
                  </>
                )}
              </>
            )}
            <Button className="min-h-11" type="submit">
              {t(action.kind === "submission" ? "m71.action.confirm" : "common.save")}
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
