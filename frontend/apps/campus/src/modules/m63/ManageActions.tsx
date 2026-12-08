import type {
  ServiceAiDecisionInput,
  ServiceCatalogueItem,
  ServiceDeskAiSuggestion,
  ServiceRequest,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAssignServiceRequest,
  useDecideServiceAiSuggestion,
  useServiceDeskAiSuggestions,
  useSetServiceRequestStatus,
  useStaffEmployments,
} from "@nexus/services";
import { Badge, Button, EmptyState, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { m63ErrorKey } from "./actionError";

type Status = ServiceRequest["status"];
const transitions: Record<Status, readonly Status[]> = {
  open: ["in_progress", "waiting", "resolved", "withdrawn"],
  in_progress: ["waiting", "resolved"],
  waiting: ["in_progress", "resolved", "withdrawn"],
  resolved: ["closed", "in_progress"],
  closed: [],
  withdrawn: [],
};
const decisions = ["accepted", "edited", "rejected"] as const;
const triageDecisions = ["accepted", "rejected"] as const;

export function ManageActions({
  request,
  catalogue,
}: {
  readonly request: ServiceRequest;
  readonly catalogue: readonly ServiceCatalogueItem[];
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const staffName = useM49StaffName();
  const staff = useStaffEmployments();
  const assign = useAssignServiceRequest();
  const setStatus = useSetServiceRequestStatus();
  const decide = useDecideServiceAiSuggestion();
  const [staffId, setStaffId] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("");
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<{
    choice: ServiceAiDecisionInput["decision"];
    suggestion: ServiceDeskAiSuggestion;
  } | null>(null);
  const [edit, setEdit] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date());
  const moves = transitions[request.status];
  const activeStaff = staff.data?.items.filter(
    (row) =>
      (row.status === "active" || row.status === "on_notice") &&
      row.startDate <= today &&
      (row.endDate === null || row.endDate >= today) &&
      !request.namedPersonIds.includes(row.staffProfileId),
  );
  const candidates = [...new Set(activeStaff?.map((row) => row.staffProfileId))];
  const nextStatus = moves.find((value) => value === selectedStatus);
  const validStaff = !!staff.data && !staff.isError && candidates.includes(staffId);
  const editable = decision?.choice === "edited";

  function closeDecision() {
    setDecision(null);
    setEdit("");
    setError(null);
  }

  async function save(
    action: "assign" | "status" | "decision",
    event?: FormEvent<HTMLFormElement>,
  ) {
    event?.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (action === "assign" && validStaff && moves.length > 0) {
        await assign.mutateAsync({
          serviceRequestId: request.id,
          input: { staffProfileId: staffId },
        });
        setStaffId("");
      }
      if (action === "status" && nextStatus) {
        await setStatus.mutateAsync({
          serviceRequestId: request.id,
          input: { toStatus: nextStatus, note: note.trim() || null },
        });
        setSelectedStatus("");
        setNote("");
      }
      if (action === "decision" && decision && (!editable || edit.trim())) {
        await decide.mutateAsync({
          suggestionId: decision.suggestion.id,
          input: { decision: decision.choice, editedText: editable ? edit.trim() : null },
        });
        closeDecision();
      }
    } catch (failure) {
      setError(m63ErrorKey(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const errorNotice = error && (
    <p role="alert" className="text-body-sm text-danger-text">
      {t(error)}
    </p>
  );

  return (
    <section className="space-y-4 border-t border-border-default pt-3">
      <h3 className="font-semibold text-text-primary">{t("m63.manage.title")}</h3>
      {request.assignedToStaffProfileId && !staff.isError && staff.data && (
        <p className="break-words text-body-sm text-text-secondary">
          {t("m63.manage.assignedTo", { name: staffName(request.assignedToStaffProfileId, 0) })}
        </p>
      )}
      {moves.length > 0 && (
        <>
          {staff.isError ? (
            <p className="text-body-sm text-text-secondary">{t("m63.manage.directoryRequired")}</p>
          ) : !staff.data ? (
            <TimeQueryState query={staff} />
          ) : candidates.length === 0 ? (
            <p className="text-body-sm text-text-secondary">{t("m63.manage.noStaff")}</p>
          ) : (
            <form className="space-y-3" onSubmit={(event) => void save("assign", event)}>
              <Select
                className="min-h-11"
                label={t("m63.manage.staff")}
                value={staffId}
                disabled={busy}
                options={[
                  { value: "", label: t("m63.manage.chooseStaff") },
                  ...candidates.map((id, index) => ({ value: id, label: staffName(id, index) })),
                ]}
                onChange={(event) => setStaffId(event.target.value)}
              />
              <Button type="submit" className="min-h-11" disabled={busy || !validStaff}>
                {t("m63.manage.assign")}
              </Button>
            </form>
          )}
          <form className="space-y-3" onSubmit={(event) => void save("status", event)}>
            <Select
              className="min-h-11"
              label={t("m63.manage.status")}
              value={nextStatus ?? ""}
              disabled={busy}
              options={[
                { value: "", label: t("m63.manage.chooseStatus") },
                ...moves.map((value) => ({ value, label: t(`m63.status.${camel(value)}`) })),
              ]}
              onChange={(event) => setSelectedStatus(event.target.value)}
            />
            <Textarea
              label={t("m63.manage.note")}
              value={note}
              maxLength={500}
              disabled={busy}
              onChange={(event) => setNote(event.target.value)}
            />
            <Button type="submit" className="min-h-11" disabled={busy || !nextStatus}>
              {t("m63.manage.changeStatus")}
            </Button>
          </form>
        </>
      )}
      {request.kind !== "grievance" && (
        <Suggestions
          requestId={request.id}
          catalogue={catalogue}
          busy={busy}
          onChoose={(choice, suggestion) => {
            setEdit(suggestion.draftText ?? "");
            setError(null);
            setDecision({ choice, suggestion });
          }}
        />
      )}
      {!decision && errorNotice}
      <Modal
        open={decision !== null}
        onOpenChange={(open) => {
          if (!open && !busy) closeDecision();
        }}
        title={t(decision ? `m63.ai.action.${decision.choice}` : "m63.action.confirm")}
        description={t("m63.ai.confirm")}
      >
        <div className="space-y-3">
          {editable && (
            <Textarea
              label={t("m63.ai.editedText")}
              value={edit}
              maxLength={4000}
              disabled={busy}
              onChange={(event) => setEdit(event.target.value)}
            />
          )}
          {errorNotice}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-11"
              onClick={closeDecision}
              disabled={busy}
            >
              {t("common.cancel")}
            </Button>
            <Button
              className="min-h-11"
              disabled={busy || (editable && !edit.trim())}
              onClick={() => void save("decision")}
            >
              {t("m63.action.confirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}

function Suggestions({
  requestId,
  catalogue,
  busy,
  onChoose,
}: {
  readonly requestId: string;
  readonly catalogue: readonly ServiceCatalogueItem[];
  readonly busy: boolean;
  readonly onChoose: (
    choice: ServiceAiDecisionInput["decision"],
    item: ServiceDeskAiSuggestion,
  ) => void;
}) {
  const t = useText();
  const query = useServiceDeskAiSuggestions(requestId);
  const items = query.data?.items.filter((row) => row.serviceRequestId === requestId);

  if (!items) return <TimeQueryState query={query} />;
  if (items.length === 0) return <EmptyState title={t("m63.ai.empty")} />;
  return (
    <ul className="space-y-3" aria-label={t("m63.ai.title")}>
      {items.map((item) => {
        const category = catalogue.find((row) => row.id === item.suggestedCatalogueItemId);
        const choices = item.kind === "answer_draft" ? decisions : triageDecisions;
        return (
          <li key={item.id} className="space-y-2 rounded-lg border border-border-default p-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">{t("m63.ai.notice")}</Badge>
              <Badge>{t(`m63.ai.kind.${camel(item.kind)}`)}</Badge>
              <Badge>{t(`m63.ai.decision.${camel(item.decision)}`)}</Badge>
            </div>
            {category && (
              <p className="break-words">{t("m63.detail.catalogue", { name: category.name })}</p>
            )}
            {item.suggestedPriority && (
              <Badge>{t(`m63.priority.${camel(item.suggestedPriority)}`)}</Badge>
            )}
            {item.draftText && <p className="whitespace-pre-wrap break-words">{item.draftText}</p>}
            <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
              {item.reasons.map((reason, index) => (
                <li className="break-words" key={index}>
                  {reason}
                </li>
              ))}
            </ul>
            {item.decision === "pending" && (
              <div className="flex flex-wrap gap-2">
                {choices.map((choice) => (
                  <Button
                    key={choice}
                    variant="secondary"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => onChoose(choice, item)}
                  >
                    {t(`m63.ai.action.${choice}`)}
                  </Button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
