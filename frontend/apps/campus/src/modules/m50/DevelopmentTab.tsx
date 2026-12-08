import { useText } from "@nexus/i18n";
import { usePdCourses, useStaffCertifications } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { dayIn } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";

function PdCatalogue() {
  const t = useText();
  const date = useCalendarDate();
  const courses = usePdCourses();

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold text-text-primary">{t("m50.pd.title")}</h2>
      {!courses.data || readFailed(courses) ? (
        <TimeQueryState query={courses} />
      ) : courses.data.items.length === 0 ? (
        <EmptyState title={t("m50.pd.empty")} />
      ) : (
        <ul aria-label={t("m50.pd.title")} className="space-y-3">
          {courses.data.items.map((course) => (
            <li
              key={course.id}
              className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="break-words font-semibold text-text-primary">{course.title}</h3>
                <Badge>{t(`m50.pd.mode.${camel(course.mode)}`)}</Badge>
              </div>
              <div className="space-y-1 text-body-sm text-text-secondary">
                <p className="break-words">{t("m50.pd.provider", { name: course.provider })}</p>
                <p>{t("m50.pd.hours", { count: course.hours })}</p>
                {course.startsOn && <p>{t("m50.pd.starts", { date: date(course.startsOn) })}</p>}
                {course.endsOn && <p>{t("m50.pd.ends", { date: date(course.endsOn) })}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Certifications({ profileId }: { readonly profileId: string | null }) {
  const t = useText();
  const date = useCalendarDate();
  const { timeZone } = useRuntime();
  const certifications = useStaffCertifications(profileId);
  const today = dayIn(timeZone, new Date());
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 60);
  const soonDate = soon.toISOString().slice(0, 10);

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold text-text-primary">
        {t("m50.certifications.title")}
      </h2>
      {!certifications.data || readFailed(certifications) ? (
        <TimeQueryState query={certifications} />
      ) : certifications.data.items.length === 0 ? (
        <EmptyState title={t("m50.certifications.empty")} />
      ) : (
        <ul aria-label={t("m50.certifications.title")} className="space-y-3">
          {certifications.data.items.map((certification) => {
            const expiry = certification.expiresOn;
            return (
              <li
                key={certification.id}
                className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="break-words font-semibold text-text-primary">
                    {certification.name}
                  </h3>
                  {expiry && expiry >= today && expiry <= soonDate && (
                    <Badge tone="warning">{t("m50.certifications.expiresSoon")}</Badge>
                  )}
                </div>
                <div className="space-y-1 text-body-sm text-text-secondary">
                  <p className="break-words">
                    {t("m50.certifications.issuer", { name: certification.issuer })}
                  </p>
                  <p>{t("m50.certifications.issued", { date: date(certification.issuedOn) })}</p>
                  {expiry && <p>{t("m50.certifications.expires", { date: date(expiry) })}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function DevelopmentTab({
  profileId,
  canReadPd,
  needsDirectory,
}: {
  readonly profileId: string | null;
  readonly canReadPd: boolean;
  readonly needsDirectory: boolean;
}) {
  const t = useText();
  return (
    <div className="space-y-6">
      {canReadPd && <PdCatalogue />}
      {needsDirectory ? (
        <p className="text-body-sm text-text-secondary">{t("m50.certifications.needsDirectory")}</p>
      ) : (
        <Certifications profileId={profileId} />
      )}
    </div>
  );
}
