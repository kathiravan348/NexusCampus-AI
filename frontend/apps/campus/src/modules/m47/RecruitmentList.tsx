import type { JobPost } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useApplicants, useJobPosts } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { useCalendarDate } from "../m38/SupportPlanList";
import { STAGE_TONE } from "./ApplicantActions";
import { ApplicantDetail } from "./ApplicantDetail";
import { JobPostActions } from "./JobPostActions";
import { HrQueryState } from "./StaffList";

const JOB_TONE = { draft: "neutral", published: "success", closed: "warning" } as const;

const RANK = { published: 0, draft: 1, closed: 2 } as const;

/** Posts that are open now first, then drafts, then the closed ones; the latest of each on top. */
const inOrder = (rows: readonly JobPost[]) =>
  [...rows].sort(
    (a, b) => RANK[a.status] - RANK[b.status] || b.createdAt.localeCompare(a.createdAt),
  );

function JobApplicants({
  jobPostId,
  jobTitle,
  onOpenApplicant,
}: {
  readonly jobPostId: string;
  readonly jobTitle: string;
  readonly onOpenApplicant: (applicantId: string) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const appliedDate = (instant: string) => formatDate(instant, { locale: safe, timeZone });
  const applicants = useApplicants(jobPostId);

  if (!applicants.data || readFailed(applicants)) return <HrQueryState query={applicants} />;

  return (
    <section className="space-y-3" aria-labelledby="m47-applicants-title">
      <h3 id="m47-applicants-title" className="text-section-title font-semibold text-text-primary">
        {t("m47.applicants.title", { job: jobTitle })}
      </h3>
      {applicants.data.items.length === 0 ? (
        <EmptyState title={t("m47.applicants.empty")} />
      ) : (
        <ul aria-label={t("m47.applicants.label")} className="space-y-3">
          {applicants.data.items.map((applicant) => {
            const headingId = `m47-applicant-${applicant.id}`;
            return (
              <li
                key={applicant.id}
                className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 id={headingId} className="break-words font-semibold text-text-primary">
                      {applicant.fullName}
                    </h4>
                    <Badge tone={STAGE_TONE[applicant.stage]}>
                      {t(`m47.stage.${applicant.stage}`)}
                    </Badge>
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {t(`m47.source.${applicant.source}`)} ·{" "}
                    {t("m47.applicants.appliedOn", { date: appliedDate(applicant.createdAt) })}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  className="min-h-11 shrink-0"
                  aria-describedby={headingId}
                  onClick={() => onOpenApplicant(applicant.id)}
                >
                  {t("m47.applicants.open")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export interface RecruitmentListProps {
  readonly selectedJobPostId: string | null;
  readonly onSelectJobPost: (jobPostId: string | null) => void;
  readonly selectedApplicantId: string | null;
  readonly onSelectApplicant: (applicantId: string | null) => void;
}

/** Job posts and their applicants; opening an applicant shows `ApplicantDetail`. */
export function RecruitmentList({
  selectedJobPostId,
  onSelectJobPost,
  selectedApplicantId,
  onSelectApplicant,
}: RecruitmentListProps) {
  const t = useText();
  const calendarDate = useCalendarDate();
  const jobs = useJobPosts();
  const [notice, setNotice] = useState<MessageKey | null>(null);

  if (selectedApplicantId !== null) {
    return (
      <ApplicantDetail applicantId={selectedApplicantId} onBack={() => onSelectApplicant(null)} />
    );
  }

  if (!jobs.data || readFailed(jobs)) return <HrQueryState query={jobs} />;

  const selectedJob = jobs.data.items.find((job) => job.id === selectedJobPostId) ?? null;

  return (
    <div className="space-y-6">
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p
            role="status"
            className="rounded-md border border-border-default bg-bg-surface px-4 py-3 text-body-sm text-text-primary"
          >
            {t(notice)}
          </p>
        )}
      </div>
      <section className="space-y-3" aria-labelledby="m47-jobs-title">
        <h2 id="m47-jobs-title" className="text-section-title font-semibold text-text-primary">
          {t("m47.jobs.title")}
        </h2>
        {jobs.data.items.length === 0 ? (
          <EmptyState title={t("m47.jobs.empty")} />
        ) : (
          <ul aria-label={t("m47.jobs.label")} className="space-y-3">
            {inOrder(jobs.data.items).map((job) => {
              const selected = selectedJobPostId === job.id;
              const headingId = `m47-job-${job.id}`;
              return (
                <li
                  key={job.id}
                  className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 id={headingId} className="break-words font-semibold text-text-primary">
                        {job.title}
                      </h3>
                      <Badge tone={JOB_TONE[job.status]}>{t(`m47.jobStatus.${job.status}`)}</Badge>
                      {job.aiDrafted && <Badge tone="info">{t("m47.jobs.aiDrafted")}</Badge>}
                    </div>
                    <p className="break-words text-body-sm text-text-secondary">
                      {job.channels.length > 0
                        ? t("m47.jobs.channels", {
                            channels: job.channels.map((channel) => channel.providerKey).join(", "),
                          })
                        : t("m47.jobs.noChannels")}{" "}
                      · {t("m47.jobs.closesOn", { date: calendarDate(job.closesOn) })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-start gap-2 shrink-0">
                    <JobPostActions
                      jobPostId={job.id}
                      status={job.status}
                      aiDrafted={job.aiDrafted}
                      describedBy={headingId}
                      onNotice={setNotice}
                    />
                    <Button
                      variant={selected ? "primary" : "secondary"}
                      className="min-h-11 shrink-0"
                      aria-pressed={selected}
                      aria-describedby={headingId}
                      onClick={() => {
                        onSelectApplicant(null);
                        onSelectJobPost(selected ? null : job.id);
                      }}
                    >
                      {t(selected ? "m47.jobs.selected" : "m47.jobs.viewApplicants")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {selectedJob && (
        <JobApplicants
          jobPostId={selectedJob.id}
          jobTitle={selectedJob.title}
          onOpenApplicant={onSelectApplicant}
        />
      )}
    </div>
  );
}
