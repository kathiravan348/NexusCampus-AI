import { useText, formatDateTime, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { useGateAttempt, useGatePickups, useGateRelease, useThisDeviceId } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./PassesTab";

export function GatePickup() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const [page, setPage] = useState(1);
  const [choice, setChoice] = useState("");
  const online = useOnline();
  const deviceId = useThisDeviceId();
  const desk = useGatePickups(page, online);
  const attempt = useGateAttempt();
  const release = useGateRelease();
  const action = useOnlineAction();
  const data = desk.data;
  const live = online && !desk.isError && !desk.isPaused && !!data;
  if (desk.isError || (!data && online)) return <TimeQueryState query={desk} />;
  return (
    <section className="space-y-3">
      <h2>{t("m60.pickup.title")}</h2>
      {!live && <p role="status">{t("m60.pickup.hold")}</p>}
      {!deviceId && <p>{t("m60.pickup.device")}</p>}
      {data && (
        <p>
          {t("m60.desk.updated", {
            time: formatDateTime(new Date(desk.dataUpdatedAt).toISOString(), {
              locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
              timeZone,
            }),
          })}
        </p>
      )}
      <Button disabled={!online || desk.isFetching} onClick={() => void desk.refetch()}>
        {t("m60.pickup.refresh")}
      </Button>
      {release.isSuccess &&
        release.data.released &&
        data?.items.some(
          (r) =>
            r.learnerId === release.variables.learnerId &&
            r.day === release.variables.day &&
            r.collected,
        ) && (
          <p role="status">
            {t("m60.pickup.saved", {
              name:
                data?.items.find((r) => r.learnerId === release.variables.learnerId)?.name ?? "",
            })}
          </p>
        )}
      {(attempt.isError || release.isError) && <p role="alert">{t("m60.pickup.failed")}</p>}
      {attempt.data?.queued && <p role="status">{t("m60.pickup.queued")}</p>}
      {data?.items.length === 0 && <p>{t("common.empty")}</p>}
      {data?.items.map((row) => {
        const { learnerId, day, dismissal, name } = row;
        const guardian = row.guardians.find((g) => g.id === choice);
        return (
          <article key={learnerId} className={card}>
            <h3 className="font-semibold">{name}</h3>
            {row.missingClass && <p>{t("m60.pickup.absent")}</p>}
            {row.missingPass && <p>{t("m60.pickup.pass")}</p>}
            {row.overdue && <p>{t("m60.pickup.overdue")}</p>}
            {row.collected ? (
              <p>{t("m60.pickup.collected")}</p>
            ) : !live ? (
              <Button
                disabled={!deviceId || attempt.isPending || desk.isFetching}
                onClick={() => {
                  if (deviceId)
                    attempt.mutate({ learnerId, day, deviceId, clientId: crypto.randomUUID() });
                }}
              >
                {t("m60.pickup.attempt")}
              </Button>
            ) : !row.guardians.length || !deviceId ? (
              <p>{t("m60.pickup.blocked")}</p>
            ) : (
              <ConfirmButton
                action={action}
                label={t("m60.pickup.check")}
                title={t("m60.pickup.check")}
                description={t("m60.pickup.verify", { name })}
                confirmLabel={t("m60.pickup.confirm")}
                onOpen={() => {
                  release.reset();
                  setChoice("");
                }}
                ready={!!guardian && !desk.isFetching}
                onConfirm={async () => {
                  if (!guardian) return false;
                  const success = await action.run(async () => {
                    const receipt = await release.mutateAsync({
                      learnerId,
                      day,
                      deviceId,
                      clientId: crypto.randomUUID(),
                      guardianId: guardian.id,
                      dismissal,
                      identityConfirmed: true,
                    });
                    if (!receipt.released) throw new Error("Held");
                  }, "m60.pickup.collected");
                  if (!success) void desk.refetch();
                  return success;
                }}
              >
                <Select
                  label={t("m60.pickup.guardian")}
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                  options={[
                    { value: "", label: t("m60.pickup.choose") },
                    ...row.guardians.map((g) => ({ value: g.id, label: g.name })),
                  ]}
                />
              </ConfirmButton>
            )}
          </article>
        );
      })}
      {online && page > 1 && (
        <Button
          onClick={() => {
            release.reset();
            setPage(page - 1);
          }}
        >
          {t("common.previousPage")}
        </Button>
      )}
      {online && data && page * data.pageSize < data.total && (
        <Button
          onClick={() => {
            release.reset();
            setPage(page + 1);
          }}
        >
          {t("common.nextPage")}
        </Button>
      )}
    </section>
  );
}
