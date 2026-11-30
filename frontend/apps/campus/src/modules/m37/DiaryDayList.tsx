import type { DiaryEntry, DiaryEntryInput, DiaryEntryKind } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import { useDiaryEntries, useServices } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import {
  Baby,
  CupSoda,
  Moon,
  Shapes,
  StickyNote,
  Toilet,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";

export const DIARY_OPERATION = "diary.record";

export const KIND_ICON: Readonly<Record<DiaryEntryKind, LucideIcon>> = {
  meal: Utensils,
  drink: CupSoda,
  nap: Moon,
  nappy: Baby,
  toilet: Toilet,
  activity: Shapes,
  note: StickyNote,
};

/** A diary entry recorded on this device that is still waiting in the outbox (O-2). */
export interface PendingDiaryEntry {
  readonly entryId: string;
  readonly input: DiaryEntryInput;
}

/** The viewer's own M37 entries still pending in the outbox, read from the outbox itself. */
export function usePendingDiaryEntries(): readonly PendingDiaryEntry[] {
  const { db, scope } = useServices();
  const [pending, setPending] = useState<readonly PendingDiaryEntry[]>([]);
  useEffect(() => {
    if (!scope) {
      setPending([]);
      return;
    }
    let active = true;
    const load = () => {
      void listOutbox(db, scope)
        .then((entries) => {
          if (!active) return;
          setPending(
            entries
              .filter(
                (e) =>
                  e.moduleId === "M37" &&
                  e.operation === DIARY_OPERATION &&
                  (e.status === "pending" || e.status === "syncing"),
              )
              .map((e) => ({ entryId: e.id, input: e.payload as DiaryEntryInput })),
          );
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeOutbox(db, scope, load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db, scope]);
  return pending;
}

type Row = DiaryEntryInput & { readonly key: string; readonly waiting: boolean };

/** Calendar day (`YYYY-MM-DD`) of a UTC instant in the institution's time zone, as the server stores `date`. */
function dayIn(timeZone: string, instant: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
}

export function DiaryDayList({
  learnerId,
  date,
  pending,
}: {
  learnerId: string;
  date: string;
  pending: readonly PendingDiaryEntry[];
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const entries = useDiaryEntries(learnerId, date);
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });

  if (readFailed(entries)) {
    return (
      <EmptyState
        tone="error"
        title={t("m37.list.error")}
        action={<Button onClick={() => void entries.refetch()}>{t("common.retry")}</Button>}
      />
    );
  }
  if (!entries.data) return <p role="status">{t("common.loading")}</p>;

  const saved = new Set(entries.data.items.map((e) => e.clientId));
  const rows: Row[] = [
    ...pending
      .filter(
        (p) =>
          p.input.learnerId === learnerId &&
          dayIn(timeZone, p.input.occurredAt) === date &&
          !saved.has(p.input.clientId),
      )
      .map((p) => ({ ...p.input, key: p.entryId, waiting: true })),
    ...entries.data.items.map((e: DiaryEntry) => ({ ...e, key: e.id, waiting: false })),
  ].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

  if (rows.length === 0) return <EmptyState title={t("m37.list.empty")} />;

  return (
    <ul aria-label={t("m37.list.label")} className="space-y-3">
      {rows.map((row) => {
        const Icon = KIND_ICON[row.kind];
        return (
          <li
            key={row.key}
            className="space-y-1 rounded-lg border border-border-default bg-bg-surface p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Icon className="h-5 w-5 shrink-0 text-text-secondary" aria-hidden="true" />
              <p className="font-semibold text-text-primary">{t(`m37.kind.${row.kind}`)}</p>
              <span className="text-body-sm text-text-secondary">{time(row.occurredAt)}</span>
              {row.waiting && <Badge tone="warning">{t("m37.list.waiting")}</Badge>}
            </div>
            {row.amount && (
              <p className="text-body-sm text-text-primary">
                {t("m37.list.amount", { amount: t(`m37.amount.${row.amount}`) })}
              </p>
            )}
            {row.napEndedAt && (
              <p className="text-body-sm text-text-primary">
                {t("m37.list.napUntil", { time: time(row.napEndedAt) })}
              </p>
            )}
            {row.nappyState && (
              <p className="text-body-sm text-text-primary">
                {t("m37.list.nappy", { state: t(`m37.nappy.${row.nappyState}`) })}
              </p>
            )}
            {row.note && <p className="break-words text-body text-text-primary">{row.note}</p>}
            <p className="text-body-sm text-text-secondary">
              {t(row.sharedWithFamily ? "m37.list.shared" : "m37.list.staffOnly")}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
