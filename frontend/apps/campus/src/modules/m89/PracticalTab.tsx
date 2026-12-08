import type { PracticalLogEntry } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import {
  usePracticalLogEntries,
  usePracticalProgress,
  useServices,
  type usePracticalCompetencies,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

interface PracticalTabProps {
  readonly learnerId: string;
  readonly competencies: ReturnType<typeof usePracticalCompetencies>;
  readonly online: boolean;
  readonly busy: boolean;
  readonly queued: ReadonlySet<string> | null;
  readonly canRecord: boolean;
  readonly canDecide: (entry: PracticalLogEntry) => boolean;
  readonly record: (trigger: HTMLButtonElement) => void;
  readonly signOff: (entry: PracticalLogEntry) => void;
  readonly reject: (entry: PracticalLogEntry, trigger: HTMLButtonElement) => void;
}

const statusTone = { submitted: "neutral", signed_off: "success", rejected: "danger" } as const;

export function practicalTimeAsUtc(value: string, timeZone: string): string | null {
  const wallClock = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wallClock)) return null;
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
  });
  // Check both sides of a clock change. Pick the earlier occurrence of a repeated time.
  for (const day of [-86_400_000, 86_400_000]) {
    const zone = offset.formatToParts(wallClock + day).find((part) => part.type === "timeZoneName");
    const instant = new Date(`${value}:00${zone?.value.slice(3) || "Z"}`);
    if (local.format(instant).replace(" ", "T") === value) return instant.toISOString();
  }
  return null;
}

export function usePendingPracticalWrites() {
  const { db, scope } = useServices();
  const [pending, setPending] = useState<{
    signOffs: ReadonlySet<string>;
    recording: boolean;
  } | null>(null);
  useEffect(() => {
    if (!scope) return;
    let active = true;
    const load = () => {
      void listOutbox(db, scope).then(
        (entries) => {
          if (!active) return;
          const signOffs = new Set<string>();
          let recording = false;
          for (const entry of entries) {
            if (
              entry.moduleId !== "M89" ||
              (entry.status !== "pending" && entry.status !== "syncing")
            ) {
              continue;
            }
            if (entry.operation === "practical.record") recording = true;
            if (entry.operation === "practical.signOff") {
              const payload = entry.payload as { entryId?: string };
              if (typeof payload?.entryId === "string") signOffs.add(payload.entryId);
            }
          }
          setPending({ signOffs, recording });
        },
        () => {
          if (active) setPending(null);
        },
      );
    };
    load();
    const unsubscribe = subscribeOutbox(db, scope, load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db, scope]);
  return [pending, setPending] as const;
}

export function PracticalTab({
  learnerId,
  competencies,
  online,
  busy,
  queued,
  canRecord,
  canDecide,
  record,
  signOff,
  reject,
}: PracticalTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const dateTime = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const count = (value: number) => formatNumber(value, safeLocale);
  const entries = usePracticalLogEntries(learnerId);
  const progress = usePracticalProgress(learnerId);
  const definitions = competencies.data?.items ?? [];
  const byCompetency = new Map(definitions.map((row) => [row.id, row]));
  const progressByCompetency = new Map(progress.data?.items.map((row) => [row.competencyId, row]));
  const rows = entries.data?.items ?? [];
  const card =
    "min-w-0 space-y-2 break-words rounded-lg border border-border-default bg-bg-surface p-3";

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m89.practical.competencies")}</h2>
        {!competencies.data ? (
          <TimeQueryState query={competencies} />
        ) : definitions.length === 0 ? (
          <EmptyState title={t("m89.practical.competenciesEmpty")} />
        ) : !progress.data ? (
          <TimeQueryState query={progress} />
        ) : (
          <ul aria-label={t("m89.practical.competencies")} className="space-y-2">
            {definitions.map((row) => {
              const current = progressByCompetency.get(row.id);
              const requiredHours = current ? current.requiredHours : row.requiredHours;
              return (
                <li key={row.id} className={card}>
                  <h3 className="font-semibold">{row.title}</h3>
                  <div className="flex flex-wrap gap-2">
                    <Badge>{t(`m89.competencyKind.${camel(row.kind)}`)}</Badge>
                    {current?.complete && (
                      <Badge tone="success">{t("m89.practical.complete")}</Badge>
                    )}
                  </div>
                  <p>
                    {t("m89.practical.count", {
                      current: count(current?.signedOffCount ?? 0),
                      required: count(current?.requiredSignoffs ?? row.requiredSignoffs),
                    })}
                  </p>
                  {requiredHours !== null && (
                    <p>
                      {t("m89.practical.hours", {
                        current: count(current?.signedOffHours ?? 0),
                        required: count(requiredHours),
                      })}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m89.practical.entries")}</h2>
        {canRecord && definitions.some((row) => row.active) && (
          <Button
            className="min-h-11"
            disabled={busy}
            onClick={(event) => record(event.currentTarget)}
          >
            {t("m89.action.record")}
          </Button>
        )}
        {!online && rows.some(canDecide) && (
          <p className="text-body-sm text-text-secondary">{t("m89.action.offline")}</p>
        )}
        {!entries.data ? (
          <TimeQueryState query={entries} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m89.practical.entriesEmpty")} />
        ) : (
          <ul aria-label={t("m89.practical.entries")} className="space-y-2">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <h3 tabIndex={-1} className="font-semibold">
                  {byCompetency.get(row.competencyId)?.title ?? t("m89.record.competency")}
                </h3>
                <Badge tone={statusTone[row.status]}>
                  {t(`m89.entryStatus.${camel(row.status)}`)}
                </Badge>
                <p className="text-body-sm text-text-secondary">
                  {t("m89.practical.period", {
                    start: dateTime(row.startedAt),
                    end: dateTime(row.endedAt),
                  })}
                </p>
                {row.status === "rejected" && row.rejectionNote && (
                  <p>{t("m89.practical.rejectionNote", { note: row.rejectionNote })}</p>
                )}
                {canDecide(row) && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="min-h-11"
                      disabled={busy || !queued || queued.has(row.id)}
                      onClick={() => signOff(row)}
                    >
                      {t("m89.action.signOff")}
                    </Button>
                    <Button
                      className="min-h-11"
                      variant="secondary"
                      disabled={busy || !online || !queued || queued.has(row.id)}
                      onClick={(event) => reject(row, event.currentTarget)}
                    >
                      {t("m89.action.reject")}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
