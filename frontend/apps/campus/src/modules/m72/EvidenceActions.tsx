import {
  AccreditationEvidenceLinkInputSchema,
  type AccreditationEvidenceLink,
  type AccreditationEvidenceReviewInput,
  type InstitutionType,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useLinkAccreditationEvidence,
  useReviewAccreditationEvidence,
  useTenant,
} from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent, type RefObject } from "react";
import { useAccreditationDialog } from "./actionError";
import { EvidenceSourcePicker, useEvidenceKinds } from "./EvidenceSourcePicker";

type Shared = { readonly online: boolean; readonly focusTarget: RefObject<HTMLElement> };
type Link = Shared & {
  readonly criterionId: string;
  readonly institutionTypes: readonly InstitutionType[];
};
type Review = Shared & { readonly item: AccreditationEvidenceLink };
const decisions = ["accepted", "rejected"] as const;

export function EvidenceActions(
  props: ({ readonly kind: "link" } & Link) | ({ readonly kind: "review" } & Review),
) {
  return props.kind === "link" ? <LinkEvidence {...props} /> : <ReviewEvidence {...props} />;
}

function LinkEvidence({ criterionId, institutionTypes, online, focusTarget }: Link) {
  const t = useText();
  const institution = useTenant().data?.institutions[0];
  const kinds = useEvidenceKinds();
  const link = useLinkAccreditationEvidence();
  const action = useAccreditationDialog<string>(online, focusTarget);
  const [entity, setEntity] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [invalidSummary, setInvalidSummary] = useState(false);
  const source = kinds.find((row) => row.entity === entity);
  const disabled = !online || action.busy;

  if (!institution || !institutionTypes.includes(institution.type)) return null;
  if (kinds.length === 0) return <p>{t("m72.evidence.noSources")}</p>;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source || !sourceId || !institution || !action.kind || disabled) return;
    const form = new FormData(event.currentTarget);
    if (form.get("sourceId") !== sourceId) return;
    const input = AccreditationEvidenceLinkInputSchema.safeParse({
      clientId: action.kind,
      institutionId: institution.id,
      criterionId,
      sourceModule: source.module,
      sourceRef: { entity: source.entity, id: sourceId },
      summary: form.get("summary"),
    });
    if (!input.success) {
      setInvalidSummary(true);
      event.currentTarget.querySelector("textarea")?.focus();
      return;
    }
    void action.save(() => link.mutateAsync(input.data), "m72.action.linked");
  }

  return (
    <div className="space-y-2">
      <Button
        className="min-h-11"
        variant="secondary"
        disabled={disabled}
        aria-describedby={online ? undefined : "m72-offline"}
        onClick={(event) => {
          setEntity("");
          setSourceId("");
          setInvalidSummary(false);
          action.open(crypto.randomUUID(), event.currentTarget);
        }}
      >
        {t("m72.evidence.link")}
      </Button>
      <Modal
        className="[&>div:first-child>button]:size-11"
        open={action.kind !== null}
        onOpenChange={(open) => {
          if (!open) action.close();
        }}
        title={t("m72.evidence.link")}
        description={t("m72.evidence.linkDescription")}
      >
        <form noValidate className="space-y-3" onSubmit={save}>
          {!online && <p role="status">{t("m72.action.offline")}</p>}
          <fieldset className="min-w-0 space-y-3" disabled={disabled}>
            <EvidenceSourcePicker
              kinds={kinds}
              entity={entity}
              value={sourceId}
              onChange={setSourceId}
              onKindChange={(next) => {
                setEntity(next);
                setSourceId("");
              }}
            />
            <Textarea
              name="summary"
              label={t("m72.evidence.summary")}
              required
              maxLength={500}
              className="min-h-11"
              error={invalidSummary ? t("m72.evidence.summaryError") : undefined}
              onChange={() => setInvalidSummary(false)}
            />
          </fieldset>
          {action.error && (
            <p role="alert" className="text-danger-text">
              {t(action.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="min-h-11"
              variant="secondary"
              disabled={action.busy}
              onClick={action.close}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="min-h-11"
              disabled={disabled || !sourceId || !source}
              aria-describedby={online ? undefined : "m72-offline"}
            >
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}

function ReviewEvidence({ item, online, focusTarget }: Review) {
  const t = useText();
  const review = useReviewAccreditationEvidence();
  const action = useAccreditationDialog<AccreditationEvidenceReviewInput["decision"]>(
    online,
    focusTarget,
  );
  const disabled = !online || action.busy;
  const decision = action.kind;

  return (
    <div className="space-y-2">
      {item.status === "proposed" && (
        <div className="flex flex-wrap gap-2">
          {decisions.map((choice) => (
            <Button
              key={choice}
              className="min-h-11"
              variant="secondary"
              disabled={disabled}
              aria-describedby={online ? undefined : "m72-offline"}
              onClick={(event) => action.open(choice, event.currentTarget)}
            >
              {t(`m72.evidence.${choice}`)}
            </Button>
          ))}
        </div>
      )}
      <Modal
        className="[&>div:first-child>button]:size-11"
        open={decision !== null}
        onOpenChange={(open) => {
          if (!open) action.close();
        }}
        title={t(`m72.evidence.${decision ?? "accepted"}`)}
        description={t(`m72.evidence.${decision ?? "accepted"}Description`)}
      >
        {!online && <p role="status">{t("m72.action.offline")}</p>}
        {action.error && (
          <p role="alert" className="text-danger-text">
            {t(action.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            className="min-h-11"
            variant="secondary"
            disabled={action.busy}
            onClick={action.close}
          >
            {t("common.cancel")}
          </Button>
          <Button
            className="min-h-11"
            disabled={disabled || item.status !== "proposed"}
            aria-describedby={online ? undefined : "m72-offline"}
            onClick={() => {
              if (decision && item.status === "proposed") {
                void action.save(
                  () => review.mutateAsync({ evidenceId: item.id, input: { decision } }),
                  "m72.action.evidenceReviewed",
                );
              }
            }}
          >
            {t("m72.action.confirm")}
          </Button>
        </div>
      </Modal>
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}
