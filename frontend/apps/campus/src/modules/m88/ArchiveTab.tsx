import type { ArchiveRecord } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useArchiveRecord, useArchiveRecords, useArchiveRecordVersions } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useRef, useState, type RefObject } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { LegalHoldAction } from "./LegalHoldAction";

const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function ArchiveTab({
  online,
  canManage,
}: {
  readonly online: boolean;
  readonly canManage: boolean;
}) {
  const t = useText();
  const records = useArchiveRecords();
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m88.archive.title")}</h2>
      {!records.data ? (
        <TimeQueryState query={records} />
      ) : records.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m88.archive.title")} className="space-y-2">
          {records.data.items.map((record) => (
            <ArchiveRow
              key={record.id}
              record={record}
              expanded={selected === record.id}
              toggle={() => setSelected(selected === record.id ? null : record.id)}
              online={online}
              canManage={canManage}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ArchiveRow({
  record,
  expanded,
  toggle,
  online,
  canManage,
}: {
  readonly record: ArchiveRecord;
  readonly expanded: boolean;
  readonly toggle: () => void;
  readonly online: boolean;
  readonly canManage: boolean;
}) {
  const t = useText();
  const date = useCalendarDate();
  const heading = useRef<HTMLHeadingElement>(null);
  const detailsId = useId();
  return (
    <li className={card}>
      <h3 ref={heading} tabIndex={-1} className="font-semibold">
        {record.title}
      </h3>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m88.archiveKind.label.${camel(record.kind)}`)}</Badge>
        <Badge>{t(`m88.retention.state.${camel(record.retentionState)}`)}</Badge>
        {record.legalHold && <Badge tone="warning">{t("m88.archive.legalHold")}</Badge>}
      </div>
      {record.subject && (
        <p>
          {t("m88.archive.subject", {
            entity: t(`m88.entity.kind.${camel(record.subject.entity)}`),
          })}
        </p>
      )}
      <p>{t("m88.archive.source", { module: record.sourceModule })}</p>
      {record.retainUntil && (
        <p>{t("m88.archive.retainUntil", { date: date(record.retainUntil) })}</p>
      )}
      <Button
        className="min-h-11"
        variant="secondary"
        aria-expanded={expanded}
        aria-controls={expanded ? detailsId : undefined}
        onClick={toggle}
      >
        {t(expanded ? "m88.detail.hide" : "m88.detail.view")}
      </Button>
      {expanded && (
        <div id={detailsId} className="space-y-3 border-t border-border-default pt-3">
          <ArchiveDetail
            recordId={record.id}
            focusTarget={heading}
            online={online}
            canManage={canManage}
          />
        </div>
      )}
    </li>
  );
}

function ArchiveDetail({
  recordId,
  focusTarget,
  online,
  canManage,
}: {
  readonly recordId: string;
  readonly focusTarget: RefObject<HTMLElement>;
  readonly online: boolean;
  readonly canManage: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const record = useArchiveRecord(recordId);
  const versions = useArchiveRecordVersions(recordId);
  if (!record.data) return <TimeQueryState query={record} />;

  return (
    <>
      <h4 className="font-semibold">{t("m88.version.title")}</h4>
      {!versions.data ? (
        <TimeQueryState query={versions} />
      ) : versions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m88.version.title")} className="space-y-2">
          {versions.data.items.map((version) => (
            <li key={version.id} className={card}>
              <h5 className="font-semibold">
                {t("m88.version.number", { version: formatNumber(version.version, safeLocale) })}
              </h5>
              <p>{t(`m88.version.reason.${camel(version.reason)}`)}</p>
              <p>{t("m88.version.size", { size: formatNumber(version.sizeBytes, safeLocale) })}</p>
              <p>{t("m88.version.mediaType", { type: version.mediaType })}</p>
              <p>
                {t("m88.version.recordedAt", {
                  date: formatDateTime(version.createdAt, { locale: safeLocale, timeZone }),
                })}
              </p>
            </li>
          ))}
        </ul>
      )}
      {canManage && record.data.retentionState !== "crypto_shredded" && (
        <LegalHoldAction record={record.data} online={online} focusTarget={focusTarget} />
      )}
    </>
  );
}
