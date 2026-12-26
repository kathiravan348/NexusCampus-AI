import { useReaderScans } from "@nexus/services";
import { useText } from "@nexus/i18n";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { useFormats, card } from "../m80/shared";
export function ReaderResults() {
  const t = useText();
  const { time } = useFormats();
  const [page, setPage] = useState(1);
  const scans = useReaderScans(page);
  const data = scans.data;
  if (!data || scans.isError) return <TimeQueryState query={scans} />;
  return (
    <section className="space-y-3">
      <h2>{t("m80.reader.results")}</h2>
      <p>{t("m80.reader.warning")}</p>
      <Button onClick={() => void scans.refetch()} disabled={scans.isFetching}>
        {t("m80.reader.refresh")}
      </Button>
      {!data.items.length && <p>{t("common.empty")}</p>}
      {data.items.map((r) => (
        <article key={r.id} className={card}>
          <h3>
            {r.name} · {t(`m60.gate.direction.${r.direction}`)}
          </h3>
          <p>{t("m80.reader.times", { scan: time(r.scannedAt), received: time(r.receivedAt) })}</p>
        </article>
      ))}
      {page > 1 && <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>}
      {page * data.pageSize < data.total && (
        <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
      )}
    </section>
  );
}
