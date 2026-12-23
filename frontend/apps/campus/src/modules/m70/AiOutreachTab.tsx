import {
  DonorSegmentDecisionSchema,
  type AppealDraft,
  type AppealDraftDecision,
  type DonorSegment,
  type DonorSegmentDecision,
} from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAppealDrafts, useCampaigns, useDonorSegments } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./AlumniTab";
import { DraftDecisions, SegmentDecisions } from "./OutreachDecisions";
import { WriteNotice } from "./DialogFooter";
import { AppealSending } from "./AppealSending";

const SEGMENT_TONE: Readonly<Record<DonorSegmentDecision, "neutral" | "success" | "danger">> = {
  pending: "neutral",
  accepted: "success",
  dismissed: "danger",
};

const DRAFT_TONE: Readonly<Record<AppealDraftDecision, "neutral" | "success" | "info" | "danger">> =
  {
    pending: "neutral",
    accepted: "success",
    edited: "info",
    rejected: "danger",
  };

function languageName(code: string, locale: string): string {
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  try {
    return new Intl.DisplayNames([safeLocale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * AI outreach (M70, `m70.alumni.read`; D192 rule 7, A-3…A-5, V-7).
 * Every segment and appeal draft carries "AI suggestion — a person decides", and a person sends
 * an approved draft. Segments show member count only; draft bodies render only when opened.
 */
export function AiOutreachTab() {
  const t = useText();
  const [decision, setDecision] = useState<DonorSegmentDecision | "">("");
  const [openDraftId, setOpenDraftId] = useState<string | null>(null);

  const segments = useDonorSegments(decision === "" ? {} : { decision });
  const drafts = useAppealDrafts();
  const campaigns = useCampaigns();
  const staffName = useStaffName();

  const campaignRows = useMemo(
    () => new Map((campaigns.data?.items ?? []).map((row) => [row.id, row])),
    [campaigns.data],
  );

  const decisionOptions = [
    { value: "", label: t("m70.filter.allDecisions") },
    ...DonorSegmentDecisionSchema.options.map((value) => ({
      value,
      label: t(`m70.ai.segmentDecision.${camel(value)}`),
    })),
  ];

  const segmentRows = segments.data?.items ?? null;
  const draftRows = drafts.data?.items ?? null;

  return (
    <WriteNotice>
      <div className="space-y-6">
        <section className="space-y-4">
          <h2 className="text-section-title font-semibold">{t("m70.ai.segmentsHeading")}</h2>
          <div className="max-w-xs">
            <Select
              label={t("m70.filter.decision")}
              options={decisionOptions}
              value={decision}
              onChange={(event) => setDecision(event.target.value as DonorSegmentDecision | "")}
            />
          </div>
          {!segmentRows ? (
            <TimeQueryState query={segments} />
          ) : segmentRows.length === 0 ? (
            <EmptyState title={t("m70.ai.segmentsEmpty")} />
          ) : (
            <ul aria-label={t("m70.ai.segmentsHeading")} className="space-y-3">
              {segmentRows.map((segment) => (
                <SegmentCard
                  key={segment.id}
                  segment={segment}
                  deciderName={
                    segment.decidedByStaffProfileId !== null
                      ? staffName(segment.decidedByStaffProfileId)
                      : null
                  }
                />
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-section-title font-semibold">{t("m70.ai.draftsHeading")}</h2>
          {!draftRows ? (
            <TimeQueryState query={drafts} />
          ) : draftRows.length === 0 ? (
            <EmptyState title={t("m70.ai.draftsEmpty")} />
          ) : (
            <ul aria-label={t("m70.ai.draftsHeading")} className="space-y-3">
              {draftRows.map((draft) => {
                const open = openDraftId === draft.id;
                const campaign = campaignRows.get(draft.campaignId);
                return (
                  <DraftCard
                    key={draft.id}
                    draft={draft}
                    campaignTitle={campaign?.title ?? t("m70.common.none")}
                    campaignLive={campaign?.status === "live"}
                    deciderName={
                      draft.decidedByStaffProfileId !== null
                        ? staffName(draft.decidedByStaffProfileId)
                        : null
                    }
                    open={open}
                    onToggle={() => setOpenDraftId(open ? null : draft.id)}
                  />
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </WriteNotice>
  );
}

function SegmentCard({
  segment,
  deciderName,
}: {
  readonly segment: DonorSegment;
  readonly deciderName: string | null;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t("m70.ai.label")}</Badge>
          <h3 className="font-semibold text-text-primary">{segment.name}</h3>
          <Badge tone={SEGMENT_TONE[segment.decision]}>
            {t(`m70.ai.segmentDecision.${camel(segment.decision)}`)}
          </Badge>
        </div>
        <span className="text-body-sm font-medium text-text-secondary">
          {t("m70.ai.segmentCount", { count: segment.alumnusIds.length })}
        </span>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m70.ai.reasons")}</p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
          {segment.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <p className="text-body-sm text-text-secondary">
        {deciderName !== null && segment.decidedAt !== null
          ? t("m70.ai.decidedBy", {
              name: deciderName,
              time: formatDateTime(segment.decidedAt, { locale: safeLocale, timeZone }),
            })
          : t("m70.ai.notDecided")}
      </p>
      <SegmentDecisions segment={segment} />
    </li>
  );
}

function DraftCard({
  draft,
  campaignTitle,
  campaignLive,
  deciderName,
  open,
  onToggle,
}: {
  readonly draft: AppealDraft;
  readonly campaignTitle: string;
  readonly campaignLive: boolean;
  readonly deciderName: string | null;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">{t("m70.ai.label")}</Badge>
            <h3 className="font-semibold text-text-primary">{draft.subject}</h3>
            <Badge tone={DRAFT_TONE[draft.decision]}>
              {t(`m70.ai.draftDecision.${camel(draft.decision)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
            <span>{campaignTitle}</span>
            <span>{t("m70.ai.language", { language: languageName(draft.locale, locale) })}</span>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t(open ? "m70.ai.hideDraft" : "m70.ai.showDraft")}
        </Button>
      </div>
      {open && (
        <p className="border-t border-border-default pt-2 text-body-sm text-text-primary">
          {draft.body}
        </p>
      )}
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m70.ai.reasons")}</p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
          {draft.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <p className="text-body-sm text-text-secondary">
        {deciderName !== null && draft.decidedAt !== null
          ? t("m70.ai.decidedBy", {
              name: deciderName,
              time: formatDateTime(draft.decidedAt, { locale: safeLocale, timeZone }),
            })
          : t("m70.ai.notDecided")}
      </p>
      <DraftDecisions draft={draft} />
      <AppealSending draft={draft} live={campaignLive} />
    </li>
  );
}
