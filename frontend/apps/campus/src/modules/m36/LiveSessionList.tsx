import type { LiveSession } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useLiveSessions } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { CalendarClock, CircleCheck, CircleX, Radio } from "lucide-react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";

export type Space = { id: string; title: string; staffProfileIds: readonly string[] };
const icons = { scheduled: CalendarClock, live: Radio, ended: CircleCheck, cancelled: CircleX };

export function useSessionTime() {
  const { locale, timeZone } = useRuntime();
  return (iso: string) =>
    formatDateTime(iso, { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone });
}

function compareSessions(a: LiveSession, b: LiveSession) {
  const rank = { scheduled: 0, live: 1, ended: 2, cancelled: 3 };
  return (
    rank[a.status] - rank[b.status] ||
    (a.status === "scheduled" ? 1 : -1) *
      (Date.parse(a.scheduledStart) - Date.parse(b.scheduledStart))
  );
}

export function LiveSessionList({
  spaces,
  filter,
  onFilter,
  onOpen,
}: {
  spaces: readonly Space[];
  filter: string;
  onFilter: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const t = useText();
  const time = useSessionTime();
  const query = useLiveSessions();
  if (!query.data || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  const names = new Map(spaces.map((s) => [s.id, s.title]));
  for (const { courseSpaceId } of query.data.items) {
    if (courseSpaceId && !names.has(courseSpaceId)) {
      names.set(courseSpaceId, t("m36.page.unnamedSpace", { number: names.size + 1 }));
    }
  }
  const rows = query.data.items
    .filter((row) => !filter || row.courseSpaceId === filter)
    .sort(compareSessions);
  return (
    <div className="space-y-4">
      <LastSynced updatedAt={query.dataUpdatedAt} />
      <Select
        label={t("m36.page.space")}
        value={filter}
        onChange={(e) => onFilter(e.target.value)}
        options={[
          { value: "", label: t("m36.page.all") },
          ...Array.from(names, ([value, label]) => ({ value, label })),
        ]}
      />
      {!rows.length ? (
        <EmptyState title={t("m36.list.empty")} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((row) => {
            const Icon = icons[row.status];
            return (
              <li
                key={row.id}
                className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
              >
                <h2>
                  <Button
                    variant="secondary"
                    className="max-w-full whitespace-normal break-words"
                    onClick={() => onOpen(row.id)}
                  >
                    {row.title}
                  </Button>
                </h2>
                <p className="break-words">
                  {row.courseSpaceId ? names.get(row.courseSpaceId) : t("m36.page.institution")}
                </p>
                <p>
                  {t("m36.list.range", {
                    start: time(row.scheduledStart),
                    end: time(row.scheduledEnd),
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="neutral">
                    <Icon className="size-4" aria-hidden="true" />
                    {t(`m36.status.${row.status}`)}
                  </Badge>
                  {row.recordingEnabled && <Badge tone="info">{t("m36.list.recorded")}</Badge>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
