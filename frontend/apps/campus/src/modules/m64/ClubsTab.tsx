import type { Club, ClubMembership, ClubRole } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useClubMemberships, useClubs } from "@nexus/services";
import { Badge, Button, EmptyState, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./EventsTab";

export const CLUB_ROLE_TONE: Readonly<Record<ClubRole, "neutral" | "brand" | "info">> = {
  member: "neutral",
  captain: "brand",
  secretary: "info",
};

/** Clubs and memberships (M64, `m64.events.read`). Memberships load only when a club is opened. */
export function ClubsTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const [includeInactive, setIncludeInactive] = useState(false);
  const [openClubId, setOpenClubId] = useState<string | null>(null);

  const clubs = useClubs(canManage && includeInactive ? {} : { active: true });
  const staffName = useStaffName();

  const sorted = clubs.data
    ? [...clubs.data.items].sort((a, b) => a.name.localeCompare(b.name))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m64.tab.clubs")}</h2>
        {canManage && (
          <div className="flex min-h-11 items-center">
            <Switch
              label={t("m64.filter.includeInactive")}
              checked={includeInactive}
              onCheckedChange={(checked) => {
                setIncludeInactive(checked);
                setOpenClubId(null);
              }}
            />
          </div>
        )}
      </div>
      {!sorted ? (
        <TimeQueryState query={clubs} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m64.tab.clubs")} className="space-y-3">
          {sorted.map((club) => {
            const open = openClubId === club.id;
            const leaders = club.leaderStaffProfileIds.map(staffName).join(", ");
            return (
              <ClubCard
                key={club.id}
                club={club}
                leaders={leaders}
                canManage={canManage}
                open={open}
                onToggle={() => setOpenClubId(open ? null : club.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ClubCard({
  club,
  leaders,
  canManage,
  open,
  onToggle,
}: {
  readonly club: Club;
  readonly leaders: string;
  readonly canManage: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();
  const limit =
    club.maxMembers === null
      ? t("m64.club.noLimit")
      : t("m64.club.maxMembers", { count: club.maxMembers });

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{club.name}</h3>
            <Badge tone="neutral">{club.category}</Badge>
            {canManage && !club.active && <Badge tone="warning">{t("m64.badge.inactive")}</Badge>}
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m64.club.leaders", { names: leaders })}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{club.meetingPattern ?? t("m64.club.noMeetingPattern")}</span>
            <span>{limit}</span>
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
          {t(open ? "m64.club.hideMembers" : "m64.club.showMembers")}
        </Button>
      </div>
      {open && <ClubMembersList clubId={club.id} />}
    </li>
  );
}

function ClubMembersList({ clubId }: { readonly clubId: string }) {
  const t = useText();
  const memberships = useClubMemberships({ clubId });

  if (!memberships.data) return <TimeQueryState query={memberships} />;
  if (memberships.data.items.length === 0) return <EmptyState title={t("common.empty")} />;

  return (
    <ul
      aria-label={t("m64.club.membersHeading")}
      className="space-y-2 border-t border-border-default pt-2"
    >
      {memberships.data.items.map((membership) => (
        <MembershipRow key={membership.id} membership={membership} />
      ))}
    </ul>
  );
}

function MembershipRow({ membership }: { readonly membership: ClubMembership }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", membership.learnerId);

  return (
    <li className="min-w-0 space-y-1 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text-primary">{learnerName}</span>
        <Badge tone={CLUB_ROLE_TONE[membership.role]}>
          {t(`m64.club.role.${camel(membership.role)}`)}
        </Badge>
        {membership.leftOn !== null && <Badge tone="warning">{t("m64.club.leftBadge")}</Badge>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-text-secondary">
        <span>
          {t("m64.club.joinedOn", {
            date: formatDate(membership.joinedOn, { locale: safeLocale, timeZone }),
          })}
        </span>
        {membership.leftOn !== null && (
          <span>
            {t("m64.club.leftOn", {
              date: formatDate(membership.leftOn, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
    </li>
  );
}
