import { OnlineTestStatusSchema } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCourseSpaces, useOnlineTests } from "@nexus/services";
import { Badge, Button, Card, EmptyState, Select } from "@nexus/ui-core";
import { Eye } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import {
  OnlineTestView,
  testModeKey,
  testStatusIcon,
  testStatusKey,
  testStatusTone,
} from "./OnlineTestView";

export function OnlineTestsPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const dateOptions = { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
  const tests = useOnlineTests();
  const spaces = useCourseSpaces();
  const [params] = useSearchParams();
  const [status, setStatus] = useState("all");

  const rawSelectedId = params.get("test");
  const selectedId = rawSelectedId && rawSelectedId.trim() !== "" ? rawSelectedId : null;
  const all = tests.data?.items ?? [];
  const visible = all.filter((row) => status === "all" || row.status === status);

  const spaceTitleFor = (courseSpaceId: string | null) =>
    courseSpaceId === null
      ? t("m33.list.unassignedSpace")
      : (spaces.data?.items.find((space) => space.id === courseSpaceId)?.title ?? courseSpaceId);

  const selectedRow = selectedId ? all.find((row) => row.id === selectedId) : undefined;
  const selectedSpaceTitle = selectedRow ? spaceTitleFor(selectedRow.courseSpaceId) : undefined;
  const groupKeys = [...new Set(visible.map((row) => row.courseSpaceId ?? ""))];

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m33.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m33.page.intro")}</p>
        <LastSynced updatedAt={tests.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M33" />

      {selectedId ? (
        <OnlineTestView key={selectedId} testId={selectedId} spaceTitle={selectedSpaceTitle} />
      ) : tests.isPending ? (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("common.loading")}
        </p>
      ) : tests.isError && !tests.data ? (
        <EmptyState
          tone="error"
          title={t("m33.list.error")}
          action={<Button onClick={() => void tests.refetch()}>{t("common.retry")}</Button>}
        />
      ) : all.length === 0 ? (
        <EmptyState title={t("m33.list.empty")} description={t("m33.list.emptyBody")} />
      ) : (
        <div className="space-y-4">
          <Select
            label={t("m33.list.filter")}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            options={[
              { value: "all", label: t("m33.list.all") },
              ...OnlineTestStatusSchema.options.map((value) => ({
                value,
                label: t(testStatusKey[value]),
              })),
            ]}
            containerClassName="w-full sm:max-w-xs"
          />

          {visible.length === 0 ? (
            <EmptyState title={t("m33.list.noMatch")} />
          ) : (
            groupKeys.map((groupKey) => {
              const spaceId = groupKey === "" ? null : groupKey;
              return (
                <section key={groupKey || "unassigned"} className="space-y-2">
                  <h2 className="break-words text-section-title font-semibold text-text-primary">
                    {spaceTitleFor(spaceId)}
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {visible
                      .filter((row) => row.courseSpaceId === spaceId)
                      .map((row) => {
                        const StatusIcon = testStatusIcon[row.status];
                        return (
                          <li key={row.id} className="min-w-0">
                            <Card
                              headingAs="h3"
                              title={
                                <Link
                                  className="break-words rounded-xs text-brand-primary-text underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-ground"
                                  to={{ search: new URLSearchParams({ test: row.id }).toString() }}
                                >
                                  {row.title}
                                </Link>
                              }
                            >
                              <div className="flex flex-wrap gap-2">
                                <Badge tone="neutral">{t(testModeKey[row.mode])}</Badge>
                                <Badge tone={testStatusTone[row.status]}>
                                  <StatusIcon aria-hidden="true" className="size-4" />
                                  {t(testStatusKey[row.status])}
                                </Badge>
                                {row.proctored && (
                                  <Badge tone="warning">
                                    <Eye aria-hidden="true" className="size-4" />
                                    {t("m33.item.proctored")}
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-3 space-y-1 text-body-sm text-text-secondary">
                                <p>
                                  <time dateTime={row.opensAt}>
                                    {t("m33.item.opens", {
                                      time: formatDateTime(row.opensAt, dateOptions),
                                    })}
                                  </time>
                                </p>
                                <p>
                                  <time dateTime={row.closesAt}>
                                    {t("m33.item.closes", {
                                      time: formatDateTime(row.closesAt, dateOptions),
                                    })}
                                  </time>
                                </p>
                              </div>
                            </Card>
                          </li>
                        );
                      })}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export default OnlineTestsPage;
