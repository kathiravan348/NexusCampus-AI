import { DeviceAdapterSchema, DeviceScenarioSchema, type DeviceSimulation } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDeviceSimulation } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { card, useFormats } from "./shared";
export function DeviceSimulator() {
  const t = useText();
  const { number } = useFormats();
  const online = useOnline();
  const run = useDeviceSimulation();
  const [sample, setSample] = useState<DeviceSimulation>({ adapter: "gate", scenario: "normal" });
  const result = run.data;
  return (
    <section className={card}>
      <h3 className="font-semibold">{t("m80.sim.title")}</h3>
      <p>{t("m80.sim.note")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("m80.sim.adapter")}
          value={sample.adapter}
          disabled={run.isPending}
          options={DeviceAdapterSchema.options.map((value) => ({
            value,
            label: t(`m80.sim.${value}`),
          }))}
          onChange={(e) => {
            run.reset();
            setSample({ ...sample, adapter: DeviceAdapterSchema.parse(e.target.value) });
          }}
        />
        <Select
          label={t("m80.sim.scenario")}
          value={sample.scenario}
          disabled={run.isPending}
          options={DeviceScenarioSchema.options.map((value) => ({
            value,
            label: t(`m80.sim.${value}`),
          }))}
          onChange={(e) => {
            run.reset();
            setSample({ ...sample, scenario: DeviceScenarioSchema.parse(e.target.value) });
          }}
        />
      </div>
      <Button disabled={!online || run.isPending} onClick={() => run.mutate(sample)}>
        {t("m80.sim.run")}
      </Button>
      {run.isError && <p role="alert">{t("common.error")}</p>}
      {result && (
        <p role="status">
          {t("m80.sim.report", {
            accepted: number(result.accepted),
            duplicates: number(result.duplicates),
            rejected: number(result.rejected),
          })}
        </p>
      )}
    </section>
  );
}
