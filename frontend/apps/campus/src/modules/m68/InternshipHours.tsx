import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useInternshipHours } from "@nexus/services";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";

/** Approved and waiting logbook hours of an opened internship (M68, L1 cached read). */
export function InternshipHours({ internshipId }: { readonly internshipId: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const query = useInternshipHours(internshipId);
  const hours = query.data;
  if (!hours) return <TimeQueryState query={query} />;
  return (
    <>
      <p>
        {t("m68.internship.hours", {
          approved: formatNumber(hours.approvedHours, safeLocale),
          required: formatNumber(hours.requiredHours, safeLocale),
        })}
      </p>
      {hours.submittedHours > 0 && (
        <p className="text-text-secondary">
          {t("m68.internship.hoursWaiting", {
            hours: formatNumber(hours.submittedHours, safeLocale),
          })}
        </p>
      )}
    </>
  );
}
