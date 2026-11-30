import { DoubtStatusSchema, type DoubtStatus } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useDoubtAnswers, useDoubts } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";

/** Answers to one doubt: AI answers are labelled and cite their sources (A-5); staff answers say so. */
function DoubtAnswers({ doubtId }: { doubtId: string }) {
  const t = useText();
  const answers = useDoubtAnswers(doubtId);
  if (!answers.data || readFailed(answers))
    return <LoadState {...(answers.isError && { retry: answers.refetch })} />;
  if (answers.data.items.length === 0) return <p>{t("m40.answers.empty")}</p>;
  return (
    <ul aria-label={t("m40.answers.label")} className="space-y-2">
      {answers.data.items.map((answer) => (
        <li key={answer.id} className="space-y-1 rounded-md bg-bg-raised p-3">
          <div className="flex flex-wrap gap-2">
            <Badge tone={answer.aiGenerated ? "info" : "neutral"}>
              {t(answer.aiGenerated ? "m40.answers.ai" : "m40.answers.staff")}
            </Badge>
            {answer.verifiedByStaffProfileId && (
              <Badge tone="success">{t("m40.answers.verified")}</Badge>
            )}
          </div>
          <p className="whitespace-pre-wrap break-words">{answer.text}</p>
          {answer.sources.length > 0 && (
            <div className="text-body-sm text-text-secondary">
              <p>{t("m40.answers.sources")}</p>
              <ul className="list-disc ps-5">
                {answer.sources.map((source) => (
                  <li key={source.recordId}>{source.label}</li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Learners' doubts with their status; "Open" shows the AI and teacher answers. */
export function DoubtList() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const name = usePlanLearnerName();
  const doubts = useDoubts();
  const [status, setStatus] = useState<DoubtStatus | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  if (!doubts.data || readFailed(doubts))
    return <LoadState {...(doubts.isError && { retry: doubts.refetch })} />;
  const rows = doubts.data.items.filter((row) => status === null || row.status === status);

  return (
    <div className="space-y-4">
      <Select
        label={t("m40.doubts.status")}
        value={status ?? ""}
        options={[
          { value: "", label: t("m40.doubts.allStatuses") },
          ...DoubtStatusSchema.options.map((value) => ({
            value,
            label: t(`m40.doubtStatus.${camel(value)}`),
          })),
        ]}
        onChange={(e) => {
          const parsed = DoubtStatusSchema.safeParse(e.target.value);
          setStatus(parsed.success ? parsed.data : null);
        }}
      />
      {rows.length === 0 ? (
        <EmptyState title={t("m40.doubts.empty")} />
      ) : (
        <ul aria-label={t("m40.doubts.label")} className="space-y-3">
          {rows.map((row, index) => (
            <li key={row.id} className="space-y-2 rounded-lg border border-border-default p-4">
              <p className="font-semibold">{name(row.learnerId, index)}</p>
              <p id={`m40-doubt-${row.id}`} className="whitespace-pre-wrap break-words">
                {row.text}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={row.status === "open" ? "warning" : "neutral"}>
                  {t(`m40.doubtStatus.${camel(row.status)}`)}
                </Badge>
                <span className="text-body-sm text-text-secondary">
                  {formatDate(row.createdAt, { locale: safe, timeZone })}
                </span>
              </div>
              <Button
                variant="secondary"
                className="min-h-11"
                aria-expanded={openId === row.id}
                aria-describedby={`m40-doubt-${row.id}`}
                onClick={() => setOpenId(openId === row.id ? null : row.id)}
              >
                {t(openId === row.id ? "m40.doubts.hide" : "m40.doubts.open")}
              </Button>
              {openId === row.id && <DoubtAnswers doubtId={row.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
