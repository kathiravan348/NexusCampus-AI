import {
  AllocationDecisionSchema,
  type AllocationDecision,
  type AllocationSuggestion,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useAllocationSuggestions, useHostelBlocks, useHostelRooms } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./BlocksTab";
import { SuggestionDecision } from "./SuggestionDecision";

const DECISION_TONE: Readonly<
  Record<AllocationDecision, "neutral" | "success" | "info" | "danger">
> = {
  pending: "neutral",
  accepted: "success",
  edited: "info",
  rejected: "danger",
};

/** AI room allocation suggestions (M53, `m53.hostel.manage` only; human decision controls). */
export function SuggestionsTab() {
  const t = useText();
  const [blockId, setBlockId] = useState("");
  const [decision, setDecision] = useState<AllocationDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const suggestions = useAllocationSuggestions({
    ...(blockId === "" ? {} : { blockId }),
    ...(decision === "" ? {} : { decision }),
  });
  const blocks = useHostelBlocks();
  const rooms = useHostelRooms();

  const blockNames = useMemo(
    () => new Map((blocks.data?.items ?? []).map((b) => [b.id, b.name])),
    [blocks.data],
  );
  const roomNumbers = useMemo(
    () => new Map((rooms.data?.items ?? []).map((r) => [r.id, r.number])),
    [rooms.data],
  );

  const blockOptions = [
    { value: "", label: t("m53.filter.allBlocks") },
    ...[...(blocks.data?.items ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => ({ value: b.id, label: b.name })),
  ];

  const decisionOptions = [
    { value: "", label: t("m53.filter.allDecisions") },
    ...AllocationDecisionSchema.options.map((value) => ({
      value,
      label: t(`m53.suggestion.decision.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m53.tab.suggestions")}</h2>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m53.filter.block")}
            options={blockOptions}
            value={blockId}
            onChange={(event) => setBlockId(event.target.value)}
          />
        </div>
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m53.filter.decision")}
            options={decisionOptions}
            value={decision}
            onChange={(event) => setDecision(event.target.value as AllocationDecision | "")}
          />
        </div>
      </div>
      {!suggestions.data ? (
        <TimeQueryState query={suggestions} />
      ) : suggestions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m53.tab.suggestions")} className="space-y-3">
          {suggestions.data.items.map((suggestion) => (
            <SuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              blockName={blockNames.get(suggestion.blockId) ?? t("m53.block.unknown")}
              roomNumbers={roomNumbers}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SuggestionCard({
  suggestion,
  blockName,
  roomNumbers,
  onNotice,
}: {
  readonly suggestion: AllocationSuggestion;
  readonly blockName: string;
  readonly roomNumbers: ReadonlyMap<string, string>;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="brand">{t("m53.suggestion.aiLabel")}</Badge>
        <Badge tone={DECISION_TONE[suggestion.decision]}>
          {t(`m53.suggestion.decision.${camel(suggestion.decision)}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{blockName}</h3>
        <span className="text-body-sm text-text-secondary">
          {formatDateTime(suggestion.createdAt, { locale: safeLocale, timeZone })}
        </span>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m53.suggestion.proposals")}
        </p>
        <ul className="list-disc ps-5 text-body-sm text-text-primary">
          {suggestion.proposals.map((proposal) => (
            <ProposalItem
              key={`${proposal.learnerId}-${proposal.roomId}-${proposal.bedNumber}`}
              learnerId={proposal.learnerId}
              roomNumber={roomNumbers.get(proposal.roomId)}
              bedNumber={proposal.bedNumber}
            />
          ))}
        </ul>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m53.suggestion.reasons")}
        </p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {suggestion.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {suggestion.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m53.suggestion.decidedAt", {
            time: formatDateTime(suggestion.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <SuggestionDecision suggestion={suggestion} onNotice={onNotice} />
    </li>
  );
}

function ProposalItem({
  learnerId,
  roomNumber,
  bedNumber,
}: {
  readonly learnerId: string;
  readonly roomNumber: string | undefined;
  readonly bedNumber: number;
}) {
  const t = useText();
  const learnerName = usePatientName("learner", learnerId);
  const room =
    roomNumber === undefined ? t("m53.room.unknown") : t("m53.room.number", { number: roomNumber });
  const bed = t("m53.allocation.bed", { number: bedNumber });

  return <li>{t("m53.suggestion.proposalRow", { learner: learnerName, room, bed })}</li>;
}
