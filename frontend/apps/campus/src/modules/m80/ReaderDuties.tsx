import { useState } from "react";
import { DutyChangeSchema, type DutyChange, type ReaderDuty } from "@nexus/contracts";
import { useText, formatDate, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { ReaderTrial } from "./ReaderTrial";
import { useReaderDuties } from "@nexus/services";
import { Select, Input, Button } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, useFormats } from "./shared";

export function ReaderDuties() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const { time } = useFormats();
  const [page, setPage] = useState(1);
  const { query, save } = useReaderDuties(page);
  const [version, setVersion] = useState(0);
  const [selected, choose] = useState("");
  const [targetId, target] = useState("");
  const [backups, setBackups] = useState<string[]>([]);
  const [next, setNext] = useState("");
  const [linkId, link] = useState("");
  const [day, date] = useState("");
  const action = useOnlineAction();
  const data = query.data;
  if (!data || query.isError) return <TimeQueryState query={query} />;
  const r = data.items.find((x) => x.deviceId === selected && x.version === version);
  const options = (choices: ReaderDuty["people"]) => [
    { value: "", label: t("m80.reader.choose") },
    ...choices.map((p) => ({ value: p.id, label: p.name })),
  ];
  function reset() {
    choose("");
    target("");
    setBackups([]);
    setNext("");
    link("");
    date("");
  }
  function submit(row: ReaderDuty, change: Omit<DutyChange, "deviceId" | "version">) {
    const body = DutyChangeSchema.safeParse({
      ...change,
      deviceId: row.deviceId,
      version: row.version,
    }).data;
    if (!body) return null;
    const label = t(`m80.duty.${body.action}`);
    return (
      <ConfirmButton
        action={action}
        label={label}
        title={label}
        description={body.day ? t("m80.duty.review") : t("m80.duty.confirm", { device: row.name })}
        onConfirm={() =>
          action.run(async () => {
            await save.mutateAsync(body);
            reset();
          }, "m80.duty.saved")
        }
      />
    );
  }
  return (
    <section className="space-y-3">
      <h2>{t("m80.duty.title")}</h2>
      <Button
        onClick={() => {
          reset();
          void query.refetch();
        }}
        disabled={query.isFetching}
      >
        {t("m80.reader.refresh")}
      </Button>
      {!data.items.length && <p>{t("m80.duty.empty")}</p>}
      {data.items.map((item) => (
        <Button
          key={item.deviceId}
          onClick={() => {
            reset();
            choose(item.deviceId);
            setVersion(item.version);
            target(item.holder?.id ?? "");
            setBackups(item.backups.map((b) => b.id));
          }}
        >
          {item.name}
        </Button>
      ))}
      {page > 1 && (
        <Button
          onClick={() => {
            reset();
            setPage(page - 1);
          }}
        >
          {t("common.previousPage")}
        </Button>
      )}
      {page * data.pageSize < data.total && (
        <Button
          onClick={() => {
            reset();
            setPage(page + 1);
          }}
        >
          {t("common.nextPage")}
        </Button>
      )}
      {r && (
        <article className={card}>
          <h3>{r.name}</h3>
          <p>
            {t("m80.duty.holder")} · {r.holder?.name ?? t("m80.duty.vacant")}
          </p>
          {r.manage && (
            <div className={card}>
              <Select
                label={t("m80.duty.holder")}
                value={targetId}
                options={options(r.candidates)}
                onChange={(e) => {
                  target(e.target.value);
                  setBackups(backups.filter((b) => b !== e.target.value));
                }}
              />
              <fieldset>
                <legend>{t("m80.duty.backups")}</legend>
                {r.candidates
                  .filter((c) => c.id !== targetId)
                  .map((c) => (
                    <label key={c.id} className="flex min-h-11 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={backups.includes(c.id)}
                        onChange={(e) =>
                          setBackups(
                            e.target.checked
                              ? [...backups, c.id]
                              : backups.filter((b) => b !== c.id),
                          )
                        }
                      />
                      {c.name}
                    </label>
                  ))}
              </fieldset>
              {targetId && submit(r, { action: "assign", targetId, backups })}
            </div>
          )}
          {r.canTake && submit(r, { action: "takeover" })}
          {r.mine && <ReaderTrial key={r.deviceId} deviceId={r.deviceId} />}
          {r.mine && (
            <div className={card}>
              {r.backups.length > 0 && (
                <Select
                  label={t("m80.duty.backups")}
                  options={options(r.backups)}
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                />
              )}
              {next && submit(r, { action: "handover", targetId: next })}
              <h4>{t("m80.reader.results")}</h4>
              {r.scans.length === 0 && <p>{t("common.empty")}</p>}
              {r.scans.map((scan) => (
                <p key={scan.id}>
                  {scan.name} · {t(`m60.gate.direction.${scan.direction}`)} ·{" "}
                  {t("m80.reader.times", {
                    scan: time(scan.scannedAt),
                    received: time(scan.receivedAt),
                  })}
                </p>
              ))}
              <p>{t("m80.duty.review")}</p>
              <Select
                label={t("m80.reader.person")}
                options={options(r.people)}
                value={linkId}
                onChange={(e) => link(e.target.value)}
              />
              <Input
                type="date"
                label={t("m80.duty.day")}
                value={day}
                onChange={(e) => date(e.target.value)}
              />
              {day && linkId && submit(r, { action: "missed", day, linkId })}
              {day && linkId && submit(r, { action: "wrong", day, linkId })}
            </div>
          )}
          <h4>{t("m80.duty.history")}</h4>
          {r.recent.map((x) => (
            <p key={x.id}>
              {time(x.changedAt)} · {t(`m80.duty.${x.action}`)} {x.subject}{" "}
              {x.day &&
                formatDate(x.day, {
                  locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
                  timeZone,
                })}
            </p>
          ))}
        </article>
      )}
      <ActionResult action={action} />
    </section>
  );
}
