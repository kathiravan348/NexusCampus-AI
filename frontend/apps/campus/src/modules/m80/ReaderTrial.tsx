import { useState } from "react";
import { IsoDateSchema } from "@nexus/contracts";
import { useText, formatDate, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { useReaderTrial, useMe } from "@nexus/services";
import { Input, Button } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, useFormats } from "./shared";

export function ReaderTrial({ deviceId }: { deviceId: string }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const { time } = useFormats();
  const [first, start] = useState("");
  const [page, setPage] = useState(1);
  const me = useMe();
  const allowed = ["m17.attendance.read", "m13.learner.read"].every((p) =>
    me.data?.permissions.includes(p),
  );
  const date = allowed ? IsoDateSchema.safeParse(first).data : undefined;
  const query = useReaderTrial(deviceId, date ?? "", page);
  const data = query.data;
  if (!allowed) return null;
  return (
    <section className={card}>
      <h4>{t("m80.trial.title")}</h4>
      <p>{t("m80.trial.note")}</p>
      <Input
        type="date"
        label={t("m80.trial.first")}
        value={first}
        onChange={(e) => {
          start(e.target.value);
          setPage(1);
        }}
      />
      {date &&
        (!data || query.isError ? (
          <TimeQueryState query={query} />
        ) : (
          <>
            <Button disabled={query.isFetching} onClick={() => void query.refetch()}>
              {t("m80.reader.refresh")}
            </Button>
            {!data.items.length && <p>{t("common.empty")}</p>}
            {data.items.map((r) => (
              <article key={r.linkId + r.day} className={card}>
                <h5>
                  {r.name} ·{" "}
                  {formatDate(r.day, {
                    locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
                    timeZone,
                  })}
                </h5>
                <p>{t(`m80.trial.${r.finding}`)}</p>
                {r.repeated && <p>{t("m80.trial.repeated")}</p>}
                {r.marks.map((s, i) => (
                  <p key={i}>{t(`m17.mark.${s === "on_leave" ? "onLeave" : s}`)}</p>
                ))}
                {r.taps.map((tap, i) => (
                  <p key={i}>
                    {t(`m60.gate.direction.${tap.direction}`)} ·{" "}
                    {t("m80.reader.times", {
                      scan: time(tap.scannedAt),
                      received: time(tap.receivedAt),
                    })}
                  </p>
                ))}
              </article>
            ))}
            {page > 1 && (
              <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>
            )}
            {page * data.pageSize < data.total && (
              <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
            )}
          </>
        ))}
    </section>
  );
}
