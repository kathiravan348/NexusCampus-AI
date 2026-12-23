import type { Certification, CertificationCode, SecurityIncident, Trust } from "@nexus/contracts";
import type { ControlMessageKey } from "@nexus/i18n/control";
import type { BadgeProps } from "@nexus/ui-core";

type Tone = NonNullable<BadgeProps["tone"]>;

export const CERT_KEY: Readonly<Record<CertificationCode, ControlMessageKey>> = {
  iso27001: "p14.cert.iso27001",
  iso27701: "p14.cert.iso27701",
  soc2: "p14.cert.soc2",
  cert_in: "p14.cert.certIn",
};

export const CERT_STATUS: Readonly<
  Record<Certification["status"], { key: ControlMessageKey; tone: Tone }>
> = {
  planned: { key: "p14.certStatus.planned", tone: "neutral" },
  in_audit: { key: "p14.certStatus.inAudit", tone: "info" },
  certified: { key: "p14.certStatus.certified", tone: "success" },
  lapsed: { key: "p14.certStatus.lapsed", tone: "danger" },
};

export const SEVERITY: Readonly<
  Record<SecurityIncident["severity"], { key: ControlMessageKey; tone: Tone }>
> = {
  sev1: { key: "p14.sev.sev1", tone: "danger" },
  sev2: { key: "p14.sev.sev2", tone: "warning" },
  sev3: { key: "p14.sev.sev3", tone: "info" },
  sev4: { key: "p14.sev.sev4", tone: "neutral" },
};

export const INCIDENT_STATUS: Readonly<Record<SecurityIncident["status"], ControlMessageKey>> = {
  investigating: "p14.incStatus.investigating",
  contained: "p14.incStatus.contained",
  resolved: "p14.incStatus.resolved",
  post_mortem_done: "p14.incStatus.postMortemDone",
};

/** Texts of the public trust centre (D269). */
export const SERVICE_STATE: Readonly<
  Record<Trust.ServiceState, { key: ControlMessageKey; tone: Tone }>
> = {
  operational: { key: "p14.pub.state.operational", tone: "success" },
  degraded: { key: "p14.pub.state.degraded", tone: "warning" },
  partial_outage: { key: "p14.pub.state.partialOutage", tone: "danger" },
  major_outage: { key: "p14.pub.state.majorOutage", tone: "danger" },
  maintenance: { key: "p14.pub.state.maintenance", tone: "info" },
};

const PART_KEY: Readonly<Record<string, ControlMessageKey>> = {
  api: "p14.pub.part.api",
  web_app: "p14.pub.part.webApp",
  mobile_sync: "p14.pub.part.mobileSync",
  file_storage: "p14.pub.part.fileStorage",
  ai_gateway: "p14.pub.part.aiGateway",
  notifications: "p14.pub.part.notifications",
};
/** A part that has no text yet shows its code. */
export const partName = (t: (key: ControlMessageKey) => string, code: string) => {
  const key = PART_KEY[code];
  return key === undefined ? code : t(key);
};

export const IMPACT_KEY: Readonly<Record<Trust.StatusIncident["impact"], ControlMessageKey>> = {
  minor: "p14.pub.impact.minor",
  major: "p14.pub.impact.major",
  critical: "p14.pub.impact.critical",
  maintenance: "p14.pub.impact.maintenance",
};

export const PROGRESS_KEY: Readonly<Record<Trust.StatusIncidentState, ControlMessageKey>> = {
  investigating: "p14.pub.progress.investigating",
  identified: "p14.pub.progress.identified",
  monitoring: "p14.pub.progress.monitoring",
  resolved: "p14.pub.progress.resolved",
};

export const PUBLIC_CERT_STATUS: Readonly<
  Record<Trust.Certification["status"], { key: ControlMessageKey; tone: Tone }>
> = {
  planned: { key: "p14.certStatus.planned", tone: "neutral" },
  in_progress: { key: "p14.pub.cert.inProgress", tone: "info" },
  certified: { key: "p14.certStatus.certified", tone: "success" },
  expired: { key: "p14.pub.cert.expired", tone: "warning" },
};

/** Names of standards are the same in every language. */
export const STANDARD_KEY: Readonly<Record<Trust.Certification["standard"], ControlMessageKey>> = {
  iso_27001: "p14.cert.iso27001",
  iso_27701: "p14.cert.iso27701",
  soc2_type2: "p14.cert.soc2",
  gdpr: "p14.pub.standard.gdpr",
  dpdp: "p14.pub.standard.dpdp",
  other: "p14.pub.standard.other",
};

export const REPORT_KEY: Readonly<Record<Trust.Certification["reportAccess"], ControlMessageKey>> =
  {
    none: "p14.pub.report.none",
    nda: "p14.pub.report.nda",
    public: "p14.pub.report.public",
  };

/** Select options of a map of texts. */
export const optionsOf = <K extends string>(
  t: (key: ControlMessageKey) => string,
  keys: Readonly<Record<K, ControlMessageKey>>,
) => (Object.keys(keys) as K[]).map((value) => ({ value, label: t(keys[value]) }));
