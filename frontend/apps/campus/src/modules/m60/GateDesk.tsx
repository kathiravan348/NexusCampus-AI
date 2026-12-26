import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useVisitorPasses } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";

type Status = "checked_in" | "pre_registered" | "denied";
export function GateDesk() {
  const t = useText();
  const runtime = useRuntime();
  const options = {
    locale: isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale,
    timeZone: runtime.timeZone,
  };
  const [status, setStatus] = useState<Status>("checked_in");
  const [page, setPage] = useState(1);
  const query = useVisitorPasses({ status, page });
  const data = query.data;
  return (
    <section className="space-y-2">
      <Select
        label={t("m60.desk.title")}
        value={status}
        onChange={(e) => {
          setPage(1);
          setStatus(e.target.value as Status);
        }}
        options={[
          { value: "checked_in", label: t("m60.desk.inside") },
          { value: "pre_registered", label: t("m60.desk.waiting") },
          { value: "denied", label: t("m60.pass.status.denied") },
        ]}
      />
      {query.isError || !data ? (
        <TimeQueryState query={query} />
      ) : (
        <>
          <p>
            {t("m60.desk.updated", {
              time: formatDateTime(new Date(query.dataUpdatedAt).toISOString(), options),
            })}
          </p>
          <ul className="space-y-1">
            {data.items.map((pass) => (
              <li key={pass.id}>
                <strong>{pass.visitorName}</strong> ·{" "}
                {formatDateTime(pass.checkedInAt ?? pass.expectedFrom, options)}
                {!pass.checkedInAt && <> – {formatDateTime(pass.expectedTo, options)}</>}
              </li>
            ))}
          </ul>
          {data.items.length === 0 && <p>{t("common.empty")}</p>}
          {page > 1 && (
            <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>
          )}
          {page * data.pageSize < data.total && (
            <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
          )}
        </>
      )}
      <Button disabled={query.isFetching} onClick={() => void query.refetch()}>
        {t("m60.desk.refresh")}
      </Button>
    </section>
  );
}
