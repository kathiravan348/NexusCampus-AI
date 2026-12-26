import type { IotDevice, IotReading } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useIotDeviceIdentities, useIotDevices, useIotReadings } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { DeviceSimulator } from "./DeviceSimulator";
import { AddDevice } from "./AddDevice";
import { DeviceActions } from "./DeviceActions";
import { card, KIND_KEY, MoreRows, useFormats } from "./shared";

const STATUS = {
  pending: { key: "m80.deviceStatus.pending", tone: "info" },
  active: { key: "m80.deviceStatus.active", tone: "success" },
  faulty: { key: "m80.deviceStatus.faulty", tone: "danger" },
  retired: { key: "m80.deviceStatus.retired", tone: "neutral" },
} as const satisfies Readonly<Record<IotDevice["status"], object>>;

const METRIC_KEY = {
  temperature_c: "m80.metric.temperature",
  humidity_percent: "m80.metric.humidity",
  co2_ppm: "m80.metric.co2",
  occupancy_count: "m80.metric.occupancy",
  energy_kwh: "m80.metric.energy",
  water_litres: "m80.metric.water",
} as const satisfies Readonly<Record<IotReading["metric"], MessageKey>>;

interface Rights {
  readonly showReadings: boolean;
  readonly showCertificates: boolean;
}

/** Devices by place. Readings and certificates are asked for only with their rights (D246). */
export function DevicesTab(rights: Rights) {
  const t = useText();
  const query = useIotDevices();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m80.tab.devices")}</h2>
      {rights.showCertificates && <AddDevice />}
      {rights.showCertificates && <DeviceSimulator />}
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m80.device.empty")} />
      ) : (
        <>
          <ul aria-label={t("m80.tab.devices")} className="space-y-3">
            {rows.map((row) => (
              <DeviceCard key={row.id} device={row} {...rights} />
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}

function DeviceCard({
  device,
  showReadings,
  showCertificates,
}: Rights & { readonly device: IotDevice }) {
  const t = useText();
  const { time } = useFormats();
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{device.name}</h3>
        <Badge tone={STATUS[device.status].tone}>{t(STATUS[device.status].key)}</Badge>
      </div>
      <p>{t(KIND_KEY[device.kind])}</p>
      {device.installedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m80.device.installed", { time: time(device.installedAt) })}
        </p>
      )}
      {device.retiredAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m80.device.retired", { time: time(device.retiredAt) })}
        </p>
      )}
      {showReadings && device.kind !== "access_reader" && device.status !== "pending" && (
        <Readings deviceId={device.id} />
      )}
      {showCertificates && device.status !== "pending" && <Certificate deviceId={device.id} />}
      {showCertificates && <DeviceActions device={device} />}
    </li>
  );
}

/** The newest value of each thing a device measures; the server sends the newest first. */
function Readings({ deviceId }: { readonly deviceId: string }) {
  const t = useText();
  const { time, number } = useFormats();
  const query = useIotReadings();
  if (!query.data) return <TimeQueryState query={query} />;
  const own = query.data.items.filter((row) => row.deviceId === deviceId);
  const newest = own.filter(
    (row, index) => own.findIndex((other) => other.metric === row.metric) === index,
  );
  if (newest.length === 0) return <p>{t("m80.reading.none")}</p>;
  return (
    <>
      <h4 className="font-semibold">{t("m80.reading.title")}</h4>
      <ul className="list-disc ps-5">
        {newest.map((row) => (
          <li key={row.id}>
            {t(METRIC_KEY[row.metric], { value: number(row.value) })}
            <span className="block text-body-sm text-text-secondary">{time(row.recordedAt)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Certificate({ deviceId }: { readonly deviceId: string }) {
  const t = useText();
  const { time } = useFormats();
  const query = useIotDeviceIdentities();
  if (!query.data) return <TimeQueryState query={query} />;
  const newest = query.data.items
    .filter((row) => row.deviceId === deviceId)
    .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt))
    .at(0);
  return (
    <p className="text-body-sm text-text-secondary">
      {!newest
        ? t("m80.certificate.none")
        : newest.revokedAt !== null
          ? t("m80.certificate.revoked", { time: time(newest.revokedAt) })
          : t("m80.certificate.expires", { time: time(newest.expiresAt) })}
    </p>
  );
}
