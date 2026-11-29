import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useLearners,
  useMasteryRecords,
  useOutcomes,
  usePeople,
} from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { Circle, CircleCheck, CircleDot, CircleDashed, Star } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useRuntime } from "../../app/TenantRuntime";

// Keep a previously loaded read visible when an offline refresh fails.
export function readFailed(query: { data: unknown; isError: boolean; error: unknown }) {
  return (
    query.isError &&
    (!query.data ||
      navigator.onLine ||
      (query.error instanceof ApiRequestError && [401, 403, 404].includes(query.error.status)))
  );
}

export function LoadState({ retry }: { retry?: () => unknown }) {
  const t = useText();
  return retry ? (
    <EmptyState
      tone="error"
      title={t("common.error")}
      action={<Button onClick={() => void retry()}>{t("common.retry")}</Button>}
    />
  ) : (
    <p role="status">{t("common.loading")}</p>
  );
}

export function useLearnerName() {
  const learners = useLearners();
  const people = usePeople();
  const t = useText();
  const names = new Map(people.data?.items.map((p) => [p.id, p.legalName]));
  const byId = new Map(learners.data?.items.map((l) => [l.id, names.get(l.personId)]));
  return (id: string, index: number) =>
    byId.get(id) ?? t("m35.page.learnerNumber", { number: index + 1 });
}

export function LearnerPicker({
  ids,
  children,
}: {
  ids: string[];
  children: (learnerId: string) => ReactNode;
}) {
  const t = useText();
  const name = useLearnerName();
  const [choice, setChoice] = useState("");
  const selected = ids.includes(choice) ? choice : ids[0];
  if (!selected) return null;
  return (
    <div className="space-y-3">
      <Select
        label={t("term.learner")}
        value={selected}
        onChange={(e) => setChoice(e.target.value)}
        options={ids.map((id, index) => ({ value: id, label: name(id, index) }))}
      />
      {children(selected)}
    </div>
  );
}

const icons = {
  not_started: CircleDashed,
  emerging: Circle,
  developing: CircleDot,
  secure: CircleCheck,
  mastered: Star,
};

function MasteryRows({ spaceId, learnerId }: { spaceId: string; learnerId: string | null }) {
  const query = useMasteryRecords(learnerId, spaceId);
  const outcomes = useOutcomes(null);
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  if (!query.data || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  if (!query.data.items.length) return <EmptyState title={t("m35.mastery.empty")} />;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {query.data.items.map((row) => {
        const Icon = icons[row.level];
        const outcome = outcomes.data?.items.find((item) => item.id === row.outcomeId);
        return (
          <li
            key={row.learnerId + ":" + row.outcomeId}
            className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
          >
            <h2 className="break-words font-semibold">
              {outcome ? `${outcome.code} — ${outcome.statement}` : row.outcomeId}
            </h2>
            <Badge tone="neutral">
              <Icon aria-hidden="true" className="size-4" />
              {t(row.level === "not_started" ? "m35.level.notStarted" : `m35.level.${row.level}`)}
            </Badge>
            <p>
              {t("m35.mastery.score", {
                score: t("m33.view.percent", {
                  percent: formatNumber(row.scoreBps / 100, locale, { maximumFractionDigits: 2 }),
                }),
              })}
            </p>
            <p>{t("m35.mastery.evidence", { count: formatNumber(row.evidenceCount, locale) })}</p>
            <time dateTime={row.updatedAt}>
              {t("m35.mastery.updated", {
                time: formatDateTime(row.updatedAt, { locale, timeZone: runtime.timeZone }),
              })}
            </time>
          </li>
        );
      })}
    </ul>
  );
}

function StaffMastery({ spaceId }: { spaceId: string }) {
  const query = useMasteryRecords(null, spaceId);
  const t = useText();
  if (!query.data || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  const ids = [...new Set(query.data.items.map((row) => row.learnerId))];
  if (!ids.length) return <EmptyState title={t("m35.mastery.empty")} />;
  return (
    <LearnerPicker ids={ids}>
      {(id) => <MasteryRows spaceId={spaceId} learnerId={id} />}
    </LearnerPicker>
  );
}

export function MasteryList({ spaceId, staff }: { spaceId: string; staff: boolean }) {
  return staff ? (
    <StaffMastery spaceId={spaceId} />
  ) : (
    <MasteryRows spaceId={spaceId} learnerId={null} />
  );
}
