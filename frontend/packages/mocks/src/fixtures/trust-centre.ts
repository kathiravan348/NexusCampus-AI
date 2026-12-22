import type {
  Certification,
  DataResidencyReport,
  ResidencyStore,
  ServiceStatus,
  StatusIncident,
  SubProcessor,
} from "../../../contracts/src/trust";
import { TENANT } from "./ids";
import { TRUST_CERT, TRUST_INCIDENT, TRUST_SUBPROCESSOR } from "./ids-stage7-trust";
import { INSTITUTIONS } from "./tenants";

const generatedAt = "2026-12-22T10:00:00Z";

export const TRUST_STATUS: ServiceStatus = {
  generatedAt,
  overall: "degraded",
  components: [
    { code: "api", nameKey: "m82.component.api", region: "in", status: "operational" },
    { code: "web_app", nameKey: "m82.component.webApp", region: "eu", status: "operational" },
    {
      code: "mobile_sync",
      nameKey: "m82.component.mobileSync",
      region: "apac",
      status: "degraded",
    },
    {
      code: "file_storage",
      nameKey: "m82.component.fileStorage",
      region: "us",
      status: "operational",
    },
    { code: "ai_gateway", nameKey: "m82.component.aiGateway", region: "in", status: "operational" },
    {
      code: "notifications",
      nameKey: "m82.component.notifications",
      region: "eu",
      status: "operational",
    },
  ],
};

export const TRUST_INCIDENTS: readonly StatusIncident[] = [
  {
    id: TRUST_INCIDENT.api,
    title: "API request failures",
    impact: "major",
    componentCodes: ["api"],
    status: "resolved",
    startedAt: "2026-12-18T08:00:00Z",
    resolvedAt: "2026-12-18T09:30:00Z",
    updates: [
      {
        at: "2026-12-18T08:00:00Z",
        status: "investigating",
        message: "Elevated API request failures are under investigation.",
      },
      {
        at: "2026-12-18T08:30:00Z",
        status: "identified",
        message: "A service routing fault has been identified.",
      },
      {
        at: "2026-12-18T09:30:00Z",
        status: "resolved",
        message: "Routing has recovered and request processing is normal.",
      },
    ],
  },
  {
    id: TRUST_INCIDENT.sync,
    title: "Delayed mobile synchronisation",
    impact: "minor",
    componentCodes: ["mobile_sync"],
    status: "monitoring",
    startedAt: "2026-12-22T08:00:00Z",
    resolvedAt: null,
    updates: [
      {
        at: "2026-12-22T08:00:00Z",
        status: "investigating",
        message: "Synchronisation requests are taking longer than expected.",
      },
      {
        at: "2026-12-22T09:00:00Z",
        status: "monitoring",
        message: "Queue processing has improved and latency is being monitored.",
      },
    ],
  },
  {
    id: TRUST_INCIDENT.maintenance,
    title: "Scheduled storage maintenance",
    impact: "maintenance",
    componentCodes: ["file_storage"],
    status: "resolved",
    startedAt: "2026-12-20T02:00:00Z",
    resolvedAt: "2026-12-20T03:00:00Z",
    updates: [
      {
        at: "2026-12-20T02:00:00Z",
        status: "monitoring",
        message: "Scheduled storage servicing is underway.",
      },
      {
        at: "2026-12-20T03:00:00Z",
        status: "resolved",
        message: "Maintenance is complete and storage is available.",
      },
    ],
  },
];

const issuer = "Demo Certification Body";

export const TRUST_CERTIFICATIONS: readonly Certification[] = [
  {
    id: TRUST_CERT.iso27001,
    standard: "iso_27001",
    name: "ISO 27001",
    issuer,
    status: "certified",
    validFrom: "2026-01-01",
    validUntil: "2027-12-31",
    reportFileId: "fil-m82-iso27001",
    reportAccess: "nda",
  },
  {
    id: TRUST_CERT.dpdp,
    standard: "dpdp",
    name: "DPDP compliance assessment",
    issuer,
    status: "certified",
    validFrom: "2026-06-01",
    validUntil: "2027-06-01",
    reportFileId: "fil-m82-dpdp",
    reportAccess: "public",
  },
  {
    id: TRUST_CERT.soc2,
    standard: "soc2_type2",
    name: "SOC 2 Type II",
    issuer,
    status: "in_progress",
    validFrom: null,
    validUntil: null,
    reportFileId: null,
    reportAccess: "none",
  },
  {
    id: TRUST_CERT.iso27701,
    standard: "iso_27701",
    name: "ISO 27701",
    issuer,
    status: "planned",
    validFrom: null,
    validUntil: null,
    reportFileId: null,
    reportAccess: "none",
  },
  {
    id: TRUST_CERT.gdpr,
    standard: "gdpr",
    name: "GDPR compliance assessment",
    issuer,
    status: "expired",
    validFrom: "2025-01-01",
    validUntil: "2026-01-01",
    reportFileId: null,
    reportAccess: "none",
  },
];

export const TRUST_SUBPROCESSORS: readonly SubProcessor[] = [
  {
    id: TRUST_SUBPROCESSOR.hosting,
    name: "Demo Cloud Hosting",
    purpose: "Encrypted application data storage and backups.",
    dataCategories: ["account", "learner_record"],
    countries: ["IN", "DE", "US", "SG"],
    regions: ["in", "eu", "us", "apac"],
    since: "2026-01-01",
    until: null,
  },
  {
    id: TRUST_SUBPROCESSOR.email,
    name: "Demo Email Relay",
    purpose: "Delivery of transactional messages.",
    dataCategories: ["contact"],
    countries: ["IN", "DE", "US", "SG"],
    regions: ["in", "eu", "us", "apac"],
    since: "2026-01-01",
    until: null,
  },
  {
    id: TRUST_SUBPROCESSOR.payments,
    name: "Demo Payments Gateway",
    purpose: "Processing of payment transactions.",
    dataCategories: ["billing"],
    countries: ["IN", "DE", "US", "SG"],
    regions: ["in", "eu", "us", "apac"],
    since: "2026-02-01",
    until: null,
  },
  {
    id: TRUST_SUBPROCESSOR.errors,
    name: "Demo Error Tracking",
    purpose: "Service error diagnostics.",
    dataCategories: ["logs"],
    countries: ["DE"],
    regions: ["eu"],
    since: "2026-02-01",
    until: "2026-11-01",
  },
];

const countryByRegion = { in: "IN", eu: "DE", us: "US", apac: "SG" };

export const TRUST_RESIDENCY_REPORTS: readonly DataResidencyReport[] = INSTITUTIONS.map(
  ({ tenantId, region: homeRegion }) => {
    const outsideHomeRegion = tenantId === TENANT.riverside;
    const kinds: ResidencyStore["kind"][] = ["database", "object_storage", "backup", "logs"];
    const stores: ResidencyStore[] = kinds.map((kind) => {
      const region = outsideHomeRegion && kind === "backup" ? "us" : homeRegion;
      return { kind, region, country: countryByRegion[region], encryptedAtRest: true };
    });
    return {
      tenantId,
      homeRegion,
      generatedAt,
      stores,
      outsideHomeRegion,
      subProcessorIds: [
        TRUST_SUBPROCESSOR.hosting,
        TRUST_SUBPROCESSOR.email,
        TRUST_SUBPROCESSOR.payments,
      ],
      reportFileId: outsideHomeRegion ? "fil-m82-residency-rv" : null,
    };
  },
);
