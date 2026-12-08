import type { CoverAssignment, CoverProposal, CoverRequest } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAcceptCoverProposal,
  useAssignCover,
  useCoverProposals,
  useOverrideCoverProposal,
  useStaffEmployments,
} from "@nexus/services";
import { Badge, Button, EmptyState, Modal, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { m51ErrorKey } from "./actionError";

type Decision =
  | { readonly kind: "accept" | "override"; readonly proposal: CoverProposal }
  | { readonly kind: "assign" };

export function ProposalActions({
  request,
  assignments,
  today,
}: {
  readonly request: CoverRequest;
  readonly assignments: readonly CoverAssignment[];
  readonly today: string;
}) {
  const t = useText();
  const online = useOnline();
  const staffName = useM49StaffName();
  const proposals = useCoverProposals(request.id);
  const staff = useStaffEmployments();
  const accept = useAcceptCoverProposal();
  const override = useOverrideCoverProposal();
  const assign = useAssignCover();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [staffId, setStaffId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);

  if (!proposals.data) return <TimeQueryState query={proposals} />;

  const occupied = new Set(
    assignments.flatMap((item) =>
      item.status === "assigned" || item.status === "done" ? [item.timetableSlotId] : [],
    ),
  );
  const openPeriods = request.periods.filter(
    (period) => request.status !== "cancelled" && !occupied.has(period.timetableSlotId),
  );
  const items = proposals.data.items;
  const manualPeriods = openPeriods.filter(
    (period) =>
      !items.some(
        (item) => item.timetableSlotId === period.timetableSlotId && item.decision === "pending",
      ),
  );
  const proposedId =
    decision?.kind === "override" ? decision.proposal.proposedStaffProfileId : null;
  const directory = online && !staff.isError ? staff.data : undefined;
  const staffIds = directory
    ? directory.items.flatMap((item) =>
        (item.status === "active" || item.status === "on_notice") &&
        item.startDate <= today &&
        (item.endDate === null || item.endDate >= today)
          ? [item.staffProfileId]
          : [],
      )
    : items.map((item) => item.proposedStaffProfileId);
  const candidates = [
    ...new Set(staffIds.filter((id) => id !== request.absentStaffProfileId && id !== proposedId)),
  ];
  const needsStaff = decision?.kind === "override" || decision?.kind === "assign";
  const validStaff = candidates.includes(staffId);
  const validPeriod =
    !!directory && manualPeriods.some((period) => period.timetableSlotId === slotId);
  const periodLabel = (period: CoverRequest["periods"][number]) =>
    t("m51.period.hours", { start: period.startsAt, end: period.endsAt });

  function open(next: Decision, trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    setDecision(next);
    setStaffId("");
    setSlotId(manualPeriods.length === 1 ? (manualPeriods[0]?.timetableSlotId ?? "") : "");
    setErrorKey(null);
  }

  function close() {
    setDecision(null);
    setErrorKey(null);
    requestAnimationFrame(() => {
      const trigger = triggerRef.current;
      if (trigger?.isConnected && !trigger.disabled) trigger.focus();
      else headingRef.current?.focus();
    });
  }

  async function submit() {
    if (!decision || inFlight.current) return;
    if (!online || navigator.onLine === false) {
      setErrorKey("m51.action.offline");
      return;
    }
    if ((needsStaff && !validStaff) || (decision.kind === "assign" && !validPeriod)) {
      setErrorKey("m51.action.invalid");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setErrorKey(null);
    try {
      switch (decision.kind) {
        case "accept":
          await accept.mutateAsync({ coverProposalId: decision.proposal.id });
          break;
        case "override":
          await override.mutateAsync({
            coverProposalId: decision.proposal.id,
            input: { chosenStaffProfileId: staffId },
          });
          break;
        case "assign":
          await assign.mutateAsync({
            coverRequestId: request.id,
            timetableSlotId: slotId,
            coverStaffProfileId: staffId,
          });
          break;
      }
      close();
    } catch (error) {
      setErrorKey(m51ErrorKey(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <h3 ref={headingRef} tabIndex={-1} className="font-semibold text-text-primary">
        {t("m51.proposal.title")}
      </h3>
      {items.length === 0 ? (
        <EmptyState title={t("m51.proposal.empty")} />
      ) : (
        <ul className="space-y-3">
          {request.periods.map((period) => {
            const isOpen = openPeriods.includes(period);
            const ranked = items
              .filter(
                (item) =>
                  item.timetableSlotId === period.timetableSlotId &&
                  (isOpen || item.decision !== "pending"),
              )
              .sort((a, b) => a.rank - b.rank);
            if (ranked.length === 0) return null;
            return (
              <li key={period.timetableSlotId} className="space-y-2">
                <h4 className="font-semibold text-text-primary">{periodLabel(period)}</h4>
                <ul className="space-y-2">
                  {ranked.map((proposal, index) => (
                    <li
                      key={proposal.id}
                      className="space-y-2 rounded-lg border border-border-default p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="info">{t("m51.proposal.ai")}</Badge>
                        <Badge>{t(`m51.decision.${camel(proposal.decision)}`)}</Badge>
                      </div>
                      <p className="break-words font-semibold text-text-primary">
                        {staffName(proposal.proposedStaffProfileId, index)}
                      </p>
                      <p className="text-body-sm text-text-secondary">
                        {t("m51.proposal.rank", { rank: proposal.rank })}
                      </p>
                      <ul className="list-disc ps-5 text-body-sm text-text-secondary">
                        {proposal.reasons.map(({ code }) => (
                          <li key={code}>{t(`m51.reason.${camel(code)}`)}</li>
                        ))}
                      </ul>
                      {isOpen && proposal.decision === "pending" && (
                        <div className="flex flex-wrap gap-2">
                          {(["accept", "override"] as const).map((kind) => (
                            <Button
                              key={kind}
                              variant="secondary"
                              className="min-h-11"
                              disabled={!online || busy}
                              onClick={(event) => open({ kind, proposal }, event.currentTarget)}
                            >
                              {t(`m51.proposal.${kind}`)}
                            </Button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {manualPeriods.length > 0 && (
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!directory || busy}
          onClick={(event) => open({ kind: "assign" }, event.currentTarget)}
        >
          {t("m51.proposal.assign")}
        </Button>
      )}
      {manualPeriods.length > 0 && !directory && (!online || staff.isError) && (
        <p className="text-body-sm text-text-secondary">
          {t("m51.proposal.staffDirectoryRequired")}
        </p>
      )}
      {!online && openPeriods.length > 0 && (
        <p className="text-body-sm text-text-secondary">{t("m51.action.offline")}</p>
      )}
      <Modal
        open={decision !== null}
        onOpenChange={(next) => {
          if (!next && !busy) close();
        }}
        title={t(decision ? `m51.proposal.${decision.kind}` : "m51.action.confirm")}
        description={t(decision ? `m51.proposal.${decision.kind}Confirm` : "m51.action.confirm")}
      >
        <div className="space-y-3">
          {decision?.kind === "assign" && (
            <Select
              className="min-h-11"
              label={t("m51.proposal.period")}
              value={slotId}
              onChange={(event) => setSlotId(event.target.value)}
              options={[
                { value: "", label: t("m51.proposal.choosePeriod") },
                ...manualPeriods.map((period) => ({
                  value: period.timetableSlotId,
                  label: periodLabel(period),
                })),
              ]}
            />
          )}
          {needsStaff &&
            (staff.isPending && online ? (
              <TimeQueryState query={staff} />
            ) : candidates.length === 0 ? (
              <EmptyState title={t("m51.proposal.noStaff")} />
            ) : (
              <Select
                className="min-h-11"
                label={t("m51.proposal.staff")}
                value={staffId}
                onChange={(event) => setStaffId(event.target.value)}
                options={[
                  { value: "", label: t("m51.proposal.chooseStaff") },
                  ...candidates.map((id, index) => ({ value: id, label: staffName(id, index) })),
                ]}
              />
            ))}
          {!online && <p className="text-body-sm">{t("m51.action.offline")}</p>}
          {errorKey && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(errorKey)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="min-h-11" disabled={busy} onClick={close}>
              {t("common.back")}
            </Button>
            <Button
              className="min-h-11"
              disabled={
                !online ||
                busy ||
                (needsStaff && !validStaff) ||
                (decision?.kind === "assign" && !validPeriod)
              }
              onClick={() => void submit()}
            >
              {t("m51.action.confirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
