import type {
  DriverAssignment,
  RouteStop,
  StopAssignment,
  TransportRoute,
  Vehicle,
} from "@nexus/contracts";
import { CAMPUS, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  DRIVER_ASSIGNMENT,
  ROUTE_STOP,
  STOP_ASSIGNMENT,
  TRANSPORT_ROUTE,
  VEHICLE,
} from "./ids-stage6-transport";
import { GATE_STAFF } from "./visitors-gate";

type TenantSlug = keyof typeof TRANSPORT_ROUTE.inbound;
type PublicStop = Pick<RouteStop, "name" | "latitude" | "longitude">;

interface CampusTransport {
  tenantId: string;
  campusId: string;
  learners: readonly [string, string, string];
  /** Fictional public pickup points, ordered towards campus. */
  stops: readonly [PublicStop, PublicStop, PublicStop];
}

const campusTransport: Record<TenantSlug, CampusTransport> = {
  ls: {
    tenantId: TENANT.littleSteps,
    campusId: CAMPUS.littleSteps,
    learners: [LEARNER.lsKavya, LEARNER.lsRohan, LEARNER.lsIshaan],
    stops: [
      { name: "Lake Road stop", latitude: 12.966, longitude: 77.67 },
      { name: "Market Square stop", latitude: 12.971, longitude: 77.656 },
      { name: "Park Gate stop", latitude: 12.978, longitude: 77.646 },
    ],
  },
  rv: {
    tenantId: TENANT.riverside,
    campusId: CAMPUS.riversideNorth,
    learners: [LEARNER.rvOliver, LEARNER.rvMia, LEARNER.rvLeo],
    stops: [
      { name: "Hill Park stop", latitude: 53.833, longitude: -1.589 },
      { name: "Library Square stop", latitude: 53.824, longitude: -1.569 },
      { name: "North Parade stop", latitude: 53.813, longitude: -1.55 },
    ],
  },
  nb: {
    tenantId: TENANT.northbridge,
    campusId: CAMPUS.northbridge,
    learners: [LEARNER.nbJordan, LEARNER.nbSofia, LEARNER.nbAiden],
    stops: [
      { name: "West Park stop", latitude: 42.683, longitude: -73.833 },
      { name: "Civic Plaza stop", latitude: 42.676, longitude: -73.814 },
      { name: "College Green stop", latitude: 42.666, longitude: -73.796 },
    ],
  },
  ax: {
    tenantId: TENANT.apex,
    campusId: CAMPUS.apex,
    learners: [LEARNER.axVijay, LEARNER.axDivya, LEARNER.axArun],
    stops: [
      { name: "Garden Road stop", latitude: 13.039, longitude: 80.221 },
      { name: "Clock Tower stop", latitude: 13.049, longitude: 80.236 },
      { name: "Museum Gate stop", latitude: 13.06, longitude: 80.253 },
    ],
  },
  hm: {
    tenantId: TENANT.harmony,
    campusId: CAMPUS.harmony,
    learners: [LEARNER.hmEthan, LEARNER.hmChloe, LEARNER.hmRachel],
    stops: [
      { name: "Reservoir Park stop", latitude: 1.369, longitude: 103.841 },
      { name: "Community Hall stop", latitude: 1.354, longitude: 103.848 },
      { name: "Arts Plaza stop", latitude: 1.339, longitude: 103.854 },
    ],
  },
};

const slugs = Object.keys(campusTransport) as TenantSlug[];

export const TRANSPORT_ROUTES: readonly TransportRoute[] = slugs.flatMap((slug) => {
  const { tenantId, campusId, stops } = campusTransport[slug];
  const [first, second, third] = stops;
  const code = slug.toUpperCase();
  return [
    {
      id: TRANSPORT_ROUTE.inbound[slug],
      tenantId,
      campusId,
      code: `${code}-AM`,
      name: "Morning campus shuttle",
      direction: "to_campus",
      stops: [
        { ...first, id: ROUTE_STOP.inboundFirst[slug], order: 1, scheduledTime: "07:25" },
        { ...second, id: ROUTE_STOP.inboundSecond[slug], order: 2, scheduledTime: "07:35" },
        { ...third, id: ROUTE_STOP.inboundThird[slug], order: 3, scheduledTime: "07:45" },
      ],
      active: true,
    },
    {
      id: TRANSPORT_ROUTE.outbound[slug],
      tenantId,
      campusId,
      code: `${code}-PM`,
      name: "Afternoon campus shuttle",
      direction: "from_campus",
      stops: [
        { ...third, id: ROUTE_STOP.outboundFirst[slug], order: 1, scheduledTime: "15:40" },
        { ...second, id: ROUTE_STOP.outboundSecond[slug], order: 2, scheduledTime: "15:50" },
        { ...first, id: ROUTE_STOP.outboundThird[slug], order: 3, scheduledTime: "16:00" },
      ],
      active: slug !== "ax",
    },
  ];
});

export const VEHICLES: readonly Vehicle[] = slugs.flatMap((slug) => {
  const { tenantId } = campusTransport[slug];
  const plate = `DEMO ${slug.toUpperCase()}`;
  return [
    {
      id: VEHICLE.bus[slug],
      tenantId,
      plate: `${plate} 01`,
      seats: 36,
      kind: "bus",
      trackerProvider: "Demo GPS",
      fitnessCertificateExpiresOn: "2027-09-01",
      active: true,
    },
    {
      id: VEHICLE.minibus[slug],
      tenantId,
      plate: `${plate} 02`,
      seats: 16,
      kind: "minibus",
      trackerProvider: null,
      fitnessCertificateExpiresOn: slug === "ax" ? "2026-11-30" : "2027-08-01",
      active: slug !== "ax",
    },
  ];
});

export const DRIVER_ASSIGNMENTS: readonly DriverAssignment[] = [
  ...slugs.map((slug) => ({
    id: DRIVER_ASSIGNMENT.bus[slug],
    tenantId: campusTransport[slug].tenantId,
    vehicleId: VEHICLE.bus[slug],
    driverStaffProfileId: GATE_STAFF[slug],
    attendantStaffProfileId: slug === "rv" ? GATE_STAFF.rvLead : null,
    validFrom: "2026-12-01",
    validTo: null,
  })),
  {
    id: DRIVER_ASSIGNMENT.apexMinibus,
    tenantId: TENANT.apex,
    vehicleId: VEHICLE.minibus.ax,
    driverStaffProfileId: GATE_STAFF.ax,
    attendantStaffProfileId: null,
    validFrom: "2026-09-01",
    validTo: "2026-11-30",
  },
];

export const STOP_ASSIGNMENTS: readonly StopAssignment[] = slugs.flatMap((slug) => {
  const { tenantId, learners } = campusTransport[slug];
  const [first, second, third] = learners;
  const outbound = slug === "hm";
  const routeId = outbound ? TRANSPORT_ROUTE.outbound[slug] : TRANSPORT_ROUTE.inbound[slug];
  const common = { tenantId, routeId, createdAt: "2026-12-01T00:00:00Z", validFrom: "2026-12-01" };
  return [
    {
      ...common,
      id: STOP_ASSIGNMENT.first[slug],
      learnerId: first,
      stopId: outbound ? ROUTE_STOP.outboundFirst[slug] : ROUTE_STOP.inboundFirst[slug],
      validTo: null,
    },
    {
      ...common,
      id: STOP_ASSIGNMENT.second[slug],
      learnerId: second,
      stopId: outbound ? ROUTE_STOP.outboundSecond[slug] : ROUTE_STOP.inboundSecond[slug],
      validTo: null,
    },
    {
      ...common,
      id: STOP_ASSIGNMENT.third[slug],
      learnerId: third,
      stopId: outbound ? ROUTE_STOP.outboundThird[slug] : ROUTE_STOP.inboundThird[slug],
      validTo: slug === "ax" ? "2026-12-12" : null,
    },
  ];
});
