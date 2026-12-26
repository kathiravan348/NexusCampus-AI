import {
  ConnectorProbeSchema,
  ConnectorMonitorSchema,
  type IntegrationConnection,
  type AdapterCategorySchema,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMe, useConnectorSetup } from "@nexus/services";
import { Select, Input, Button } from "@nexus/ui-core";
import { useState } from "react";
import { ConfirmButton, ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";
import { useFormats } from "./shared";

type Category = (typeof AdapterCategorySchema.options)[number];
function categories(kind: IntegrationConnection["kind"]): Category[] {
  if (kind === "messaging_gateway") return ["sms", "whatsapp", "email"];
  if (kind === "payment_gateway") return ["payments"];
  if (kind === "other") return ["devices"];
  return ["school"];
}
export function ConnectorSetup({ row }: { readonly row: IntegrationConnection }) {
  const t = useText();
  const { time, number } = useFormats();
  const allowed = useMe().data?.permissions.includes("m75.integrations.manage") ?? false;
  const { status, save } = useConnectorSetup(row.id, allowed);
  const [provider, setProvider] = useState("");
  const [minutes, setMinutes] = useState<string>();
  const [passed, setPassed] = useState<string | null>(null);
  const action = useOnlineAction();
  if (!allowed) return null;
  const info = status.data;
  if (!info || status.isError) return <TimeQueryState query={status} />;
  const chosen = info.options.find((o) => o.provider === provider) ?? info.options[0];
  const settings = ConnectorProbeSchema.safeParse({
    provider: chosen?.provider,
    minutes: Number(minutes),
  }).data;
  const testId =
    passed &&
    passed === info.testId &&
    settings?.minutes === info.minutes &&
    row.providerKey === chosen?.provider
      ? passed
      : null;
  const monitor = ConnectorMonitorSchema.safeParse({ minutes: Number(minutes) }).data;
  const retry = info.retry;
  return (
    <section className="space-y-2">
      <p>
        {info.lastSuccess
          ? t("m75.setup.last", { time: time(info.lastSuccess) })
          : t("m75.setup.none")}
      </p>
      {info.silent && info.minutes && (
        <p role="alert">{t("m75.setup.silent", { minutes: number(info.minutes) })}</p>
      )}
      {row.status === "draft" && (
        <>
          {categories(row.kind)
            .filter((category) => !info.options.some((o) => o.category === category))
            .map((category) => (
              <p key={category}>
                {t("m75.setup.unavailable", { category: t(`m75.setup.${category}`) })}
              </p>
            ))}
          {chosen && (
            <>
              <Select
                label={t("m75.setup.adapter")}
                options={info.options.map((o) => ({
                  value: o.provider,
                  label: t(`m75.setup.${o.category}`) + " · " + o.provider,
                }))}
                value={chosen.provider}
                onChange={(e) => {
                  setProvider(e.target.value);
                  setPassed(null);
                }}
              />
              <Input
                label={t("m75.setup.interval")}
                type="number"
                min={1}
                max={525600}
                value={minutes ?? ""}
                onChange={(e) => {
                  setMinutes(e.target.value);
                  setPassed(null);
                }}
              />
              <Button
                disabled={action.disabled || !settings}
                onClick={() => {
                  if (settings)
                    void action.run(async () => {
                      setPassed(null);
                      const result = await save.mutateAsync({ action: "probe", body: settings });
                      if (!result.testId) throw new Error("Probe failed");
                      setPassed(result.testId);
                    }, "m75.setup.passed");
                }}
              >
                {t("m75.setup.test")}
              </Button>
              <Button
                disabled={action.disabled || !testId}
                onClick={() => {
                  if (testId)
                    void action.run(
                      () => save.mutateAsync({ action: "enable", body: { testId } }),
                      "m75.action.saved",
                    );
                }}
              >
                {t("m75.setup.enable")}
              </Button>
            </>
          )}
        </>
      )}
      {row.connectedAt && (
        <div className="space-y-2">
          <Input
            label={t("m75.setup.interval")}
            type="number"
            min={1}
            max={525600}
            value={minutes ?? info.minutes ?? ""}
            onChange={(e) => setMinutes(e.target.value)}
          />
          <Button
            disabled={action.disabled || !monitor || monitor.minutes === info.minutes}
            onClick={() => {
              if (monitor)
                void action.run(
                  () => save.mutateAsync({ action: "monitor", body: monitor }),
                  "m75.action.saved",
                );
            }}
          >
            {t("common.save")}
          </Button>
        </div>
      )}
      {retry && (
        <ConfirmButton
          action={action}
          label={t("m75.setup.preview")}
          title={t("m75.setup.preview")}
          confirmLabel={t("m75.setup.retry")}
          description={t("m75.setup.details", {
            entity: t(`m75.entity.${retry.entity}`),
            fields: retry.fields.join(", "),
          })}
          onConfirm={() =>
            action.run(
              () =>
                save.mutateAsync({
                  action: "retry",
                  body: { jobId: retry.jobId, fields: retry.fields },
                }),
              "m75.action.saved",
            )
          }
        />
      )}
      <ActionResult action={action} />
    </section>
  );
}
