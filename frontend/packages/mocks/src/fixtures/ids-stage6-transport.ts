/** Stable M52 fixture IDs (D16, NEX-543). */
function tenantIds(prefix: string, suffix: string) {
  return {
    ls: `${prefix}-ls-${suffix}`,
    rv: `${prefix}-rv-${suffix}`,
    nb: `${prefix}-nb-${suffix}`,
    ax: `${prefix}-ax-${suffix}`,
    hm: `${prefix}-hm-${suffix}`,
  } as const;
}

export const TRANSPORT_ROUTE = {
  inbound: tenantIds("m52rt", "inbound"),
  outbound: tenantIds("m52rt", "outbound"),
};

export const ROUTE_STOP = {
  inboundFirst: tenantIds("m52rs", "inbound-first"),
  inboundSecond: tenantIds("m52rs", "inbound-second"),
  inboundThird: tenantIds("m52rs", "inbound-third"),
  outboundFirst: tenantIds("m52rs", "outbound-first"),
  outboundSecond: tenantIds("m52rs", "outbound-second"),
  outboundThird: tenantIds("m52rs", "outbound-third"),
};

export const VEHICLE = {
  bus: tenantIds("m52vh", "bus"),
  minibus: tenantIds("m52vh", "minibus"),
};

export const DRIVER_ASSIGNMENT = {
  bus: tenantIds("m52da", "bus"),
  apexMinibus: "m52da-ax-minibus",
};

export const STOP_ASSIGNMENT = {
  first: tenantIds("m52sa", "first"),
  second: tenantIds("m52sa", "second"),
  third: tenantIds("m52sa", "third"),
};

export const TRANSPORT_TRIP = tenantIds("m52tp", "daily");

export const BOARDING_SCAN = {
  lsAbsent: "m52bs-ls-absent",
  lsCorrection: "m52bs-ls-correction",
  lsBoarded: "m52bs-ls-boarded",
  rvBoarded: "m52bs-rv-boarded",
  hmAlighted: "m52bs-hm-alighted",
} as const;

export const DELAY_ALERT = { rvTraffic: "m52dl-rv-traffic" } as const;

export const ROUTE_SUGGESTION = {
  lsPending: "m52sg-ls-pending",
  rvAccepted: "m52sg-rv-accepted",
  nbEdited: "m52sg-nb-edited",
  hmRejected: "m52sg-hm-rejected",
} as const;
