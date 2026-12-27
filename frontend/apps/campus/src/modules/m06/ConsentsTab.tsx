import type { Consent, ConsentPurpose, ConsentStatus } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useConsents } from "@nexus/services";
import { Badge, Button, DataTable, EmptyState, Select, type DataTableProps } from "@nexus/ui-core";
import { HeartHandshake } from "lucide-react";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import {
  CONSENT_STATUS_KEY,
  CONSENT_TONE,
  day,
  METHOD_KEY,
  PURPOSE_KEY,
  useNames,
} from "./privacyShared";

const PURPOSES = Object.keys(PURPOSE_KEY) as ConsentPurpose[];
const STATUSES = Object.keys(CONSENT_STATUS_KEY) as ConsentStatus[];

/** Consent records per person and purpose, filterable by purpose and status (G-6). */
export function ConsentsTab() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const [purpose, setPurpose] = useState<ConsentPurpose | "">("");
  const [status, setStatus] = useState<ConsentStatus | "">("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const consents = useConsents({
    ...(purpose ? { purpose } : {}),
    ...(status ? { status } : {}),
    page,
    pageSize,
  });
  const rows = consents.data?.items ?? [];
  const nameOf = useNames(rows.flatMap((c) => [c.personId, c.givenByPersonId]));

  const columns = useMemo<DataTableProps<Consent>["columns"]>(
    () => [
      {
        id: "person",
        accessorFn: (c) => nameOf(c.personId),
        enableSorting: false,
        header: t("m06.consents.colPerson"),
        meta: { primary: true },
      },
      {
        id: "purpose",
        accessorFn: (c) => c.purpose,
        enableSorting: false,
        header: t("m06.consents.colPurpose"),
        cell: ({ row }) => t(PURPOSE_KEY[row.original.purpose]),
      },
      {
        id: "status",
        accessorFn: (c) => c.status,
        enableSorting: false,
        header: t("m06.consents.colStatus"),
        cell: ({ row }) => (
          <Badge tone={CONSENT_TONE[row.original.status]}>
            {t(CONSENT_STATUS_KEY[row.original.status])}
          </Badge>
        ),
      },
      {
        id: "givenBy",
        header: t("m06.consents.colGivenBy"),
        enableSorting: false,
        cell: ({ row }) => {
          const by = row.original.givenByPersonId;
          return by ? nameOf(by) : t("m06.consents.self");
        },
      },
      {
        id: "method",
        header: t("m06.consents.colMethod"),
        enableSorting: false,
        cell: ({ row }) => t(METHOD_KEY[row.original.method]),
      },
      {
        id: "recorded",
        accessorFn: (c) => c.recordedAt,
        enableSorting: false,
        header: t("m06.consents.colRecorded"),
        cell: ({ row }) => (
          <span className="font-mono text-number-sm tabular-nums">
            {day(row.original.recordedAt, locale, timeZone)}
            {row.original.withdrawnAt && ` → ${day(row.original.withdrawnAt, locale, timeZone)}`}
          </span>
        ),
      },
    ],
    [t, nameOf, locale, timeZone],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Select
          label={t("m06.consents.filterPurpose")}
          options={[
            { value: "", label: t("m06.consents.allPurposes") },
            ...PURPOSES.map((p) => ({ value: p, label: t(PURPOSE_KEY[p]) })),
          ]}
          value={purpose}
          onChange={(e) => {
            setPurpose(e.target.value as ConsentPurpose | "");
            setPage(1);
          }}
          containerClassName="w-full sm:w-56"
        />
        <Select
          label={t("m06.consents.filterStatus")}
          options={[
            { value: "", label: t("m06.consents.allStatuses") },
            ...STATUSES.map((s) => ({ value: s, label: t(CONSENT_STATUS_KEY[s]) })),
          ]}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as ConsentStatus | "");
            setPage(1);
          }}
          containerClassName="w-full sm:w-48"
        />
      </div>
      <DataTable
        caption={t("m06.consents.caption")}
        columns={columns}
        data={rows}
        getRowId={(c) => c.id}
        loading={consents.isPending}
        pagination={{ page, pageSize, total: consents.data?.total ?? 0 }}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        pageSizes={[25, 50, 100]}
        error={
          consents.isError ? (
            <EmptyState
              tone="error"
              title={t("m06.privacy.error")}
              action={
                <Button variant="secondary" onClick={() => void consents.refetch()}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : undefined
        }
        emptyState={
          <EmptyState
            icon={<HeartHandshake className="h-6 w-6" />}
            title={t("m06.consents.empty")}
          />
        }
      />
    </div>
  );
}
