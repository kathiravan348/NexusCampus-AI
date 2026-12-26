import { ReaderLinkInputSchema } from "@nexus/contracts";
import { useText, formatDate, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { useIotDevices, useLinkReader, useReaderCandidates, useReaderLinks } from "@nexus/services";
import { Button, Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./shared";
export function AttendanceReaders() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const date = (value: string) =>
    formatDate(value, { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone });
  const [page, setPage] = useState(1);
  const [list, setList] = useState(1);
  const devices = useIotDevices({ kind: "access_reader" });
  const candidates = useReaderCandidates(page);
  const links = useReaderLinks(list);
  const save = useLinkReader();
  const action = useOnlineAction();
  const [deviceId, setDevice] = useState("");
  const [profileId, setProfile] = useState("");
  const [machineCode, setCode] = useState("");
  const [startsOn, setStart] = useState("");
  const [endsOn, setEnd] = useState("");
  const waiting = [devices, candidates, links].find((q) => q.isError || !q.data);
  if (waiting) return <TimeQueryState query={waiting} />;
  const readers = devices.data?.items.filter((r) => r.status === "active") ?? [];
  const people = candidates.data?.items ?? [];
  const device = readers.find((r) => r.id === deviceId);
  const person = people.find((p) => p.profileId === profileId);
  const valid = ReaderLinkInputSchema.safeParse({
    deviceId,
    profileId,
    machineCode,
    startsOn,
    endsOn,
  }).data;
  return (
    <section className="space-y-3">
      <h2>{t("m80.reader.title")}</h2>
      <p>{t("m80.reader.notice")}</p>
      {!readers.length ? (
        <p>{t("m80.reader.none")}</p>
      ) : (
        <div className={card}>
          <Select
            label={t("m80.reader.device")}
            value={deviceId}
            options={[
              { value: "", label: t("m80.reader.choose") },
              ...readers.map((r) => ({ value: r.id, label: r.name })),
            ]}
            onChange={(e) => setDevice(e.target.value)}
          />
          <Select
            label={t("m80.reader.person")}
            value={profileId}
            options={[
              { value: "", label: t("m80.reader.choose") },
              ...people.map((p) => ({
                value: p.profileId,
                label: p.name + " · " + t(`m60.gate.subject.${p.kind}`),
              })),
            ]}
            onChange={(e) => setProfile(e.target.value)}
          />
          {page > 1 && (
            <Button
              onClick={() => {
                setPage(page - 1);
                setProfile("");
              }}
            >
              {t("common.previousPage")}
            </Button>
          )}
          {candidates.data && page * candidates.data.pageSize < candidates.data.total && (
            <Button
              onClick={() => {
                setPage(page + 1);
                setProfile("");
              }}
            >
              {t("common.nextPage")}
            </Button>
          )}
          <Input
            label={t("m80.reader.code")}
            maxLength={64}
            autoComplete="off"
            value={machineCode}
            onChange={(e) => setCode(e.target.value)}
          />
          <Input
            type="date"
            label={t("m80.reader.from")}
            value={startsOn}
            onChange={(e) => setStart(e.target.value)}
          />
          <Input
            type="date"
            label={t("m80.reader.until")}
            value={endsOn}
            onChange={(e) => setEnd(e.target.value)}
          />
          {valid && device && person && (
            <ConfirmButton
              action={action}
              label={t("m80.reader.link")}
              title={t("m80.reader.link")}
              description={t("m80.reader.confirm", { name: person.name, device: device.name })}
              onConfirm={() =>
                action.run(async () => {
                  await save.mutateAsync(valid);
                  setCode("");
                  setProfile("");
                  setList(1);
                }, "m80.reader.saved")
              }
            />
          )}
          <ActionResult action={action} />
        </div>
      )}
      {links.data?.items.map((r) => (
        <p key={r.id}>
          {r.name} · {devices.data?.items.find((d) => d.id === r.deviceId)?.name} ·{" "}
          {date(r.startsOn)} – {date(r.endsOn)}
        </p>
      ))}
      {list > 1 && <Button onClick={() => setList(list - 1)}>{t("common.previousPage")}</Button>}
      {links.data && list * links.data.pageSize < links.data.total && (
        <Button onClick={() => setList(list + 1)}>{t("common.nextPage")}</Button>
      )}
    </section>
  );
}
