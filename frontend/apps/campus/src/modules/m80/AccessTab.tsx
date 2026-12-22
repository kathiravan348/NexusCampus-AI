import type { IotAccessEvent } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useIotAccessEvents, useIotDevices } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, MoreRows, useFormats } from "./shared";

const PASSED_KEY = {
  visitor: { in: "m80.access.visitorIn", out: "m80.access.visitorOut" },
  staff: { in: "m80.access.staffIn", out: "m80.access.staffOut" },
  learner: { in: "m80.access.learnerIn", out: "m80.access.learnerOut" },
  vehicle: { in: "m80.access.vehicleIn", out: "m80.access.vehicleOut" },
} as const satisfies Readonly<
  Record<IotAccessEvent["subjectKind"], Readonly<Record<IotAccessEvent["direction"], MessageKey>>>
>;

const CREDENTIAL_KEY = {
  card: "m80.credential.card",
  qr: "m80.credential.qr",
  pin: "m80.credential.pin",
  biometric_match: "m80.credential.biometric",
} as const satisfies Readonly<Record<IotAccessEvent["credential"], MessageKey>>;

const DENIED_KEY = {
  card_blocked: "m80.denied.cardBlocked",
  out_of_hours: "m80.denied.outOfHours",
  not_permitted: "m80.denied.notPermitted",
  unknown_card: "m80.denied.unknownCard",
} as const satisfies Readonly<Record<NonNullable<IotAccessEvent["deniedReason"]>, MessageKey>>;

/**
 * What the door readers recorded. It never says who: no name, no id and no way to look for a person (D216 rule 9,
 * D246). Mounted only with the access right.
 */
export function AccessTab() {
  const t = useText();
  const { time } = useFormats();
  const query = useIotAccessEvents();
  const devices = useIotDevices();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m80.tab.access")}</h2>
      <p className="text-text-secondary">{t("m80.access.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m80.access.empty")} />
      ) : (
        <>
          <ul aria-label={t("m80.tab.access")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {t(PASSED_KEY[row.subjectKind][row.direction])}
                  </h3>
                  <Badge tone={row.outcome === "granted" ? "success" : "danger"}>
                    {t(row.outcome === "granted" ? "m80.outcome.granted" : "m80.outcome.denied")}
                  </Badge>
                </div>
                <p>
                  {devices.data?.items.find((device) => device.id === row.deviceId)?.name ??
                    t("m80.kind.accessReader")}{" "}
                  · {t(CREDENTIAL_KEY[row.credential])}
                </p>
                <p className="text-body-sm text-text-secondary">{time(row.occurredAt)}</p>
                {row.deniedReason !== null && <p>{t(DENIED_KEY[row.deniedReason])}</p>}
                {row.syncedAt === null && <p>{t("m80.access.notSent")}</p>}
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
