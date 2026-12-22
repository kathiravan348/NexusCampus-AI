/** Stable M80 fixture IDs (D16). */
export const IOT_DEVICE = {
  rvGateReader: "iod-rv-gate-reader",
  rvRoomSensor: "iod-rv-room-sensor",
  rvHallCounter: "iod-rv-hall-counter",
  rvElectricity: "iod-rv-electricity",
  rvWater: "iod-rv-water",
  rvOldSensor: "iod-rv-old-sensor",
  nbGateReader: "iod-nb-gate-reader",
  nbLabSensor: "iod-nb-lab-sensor",
} as const;

export const IOT_READING = {
  rvRoomTemperature: "ior-rv-room-temperature",
  rvRoomHumidity: "ior-rv-room-humidity",
  rvRoomCo2: "ior-rv-room-co2",
  rvRoomCo2Later: "ior-rv-room-co2-later",
  rvHallMorning: "ior-rv-hall-morning",
  rvHallNoon: "ior-rv-hall-noon",
  rvElectricityFirst: "ior-rv-electricity-1",
  rvElectricitySecond: "ior-rv-electricity-2",
  rvElectricityThird: "ior-rv-electricity-3",
  rvWaterFirst: "ior-rv-water-1",
  rvWaterSecond: "ior-rv-water-2",
  rvOldTemperature: "ior-rv-old-temperature",
} as const;

export const IOT_EVENT = {
  rvStaffIn: "ioe-rv-staff-in",
  rvLearnerOut: "ioe-rv-learner-out",
  rvVisitorIn: "ioe-rv-visitor-in",
  rvVehicleDenied: "ioe-rv-vehicle-denied",
  nbLateDenied: "ioe-nb-late-denied",
  nbUnknownCard: "ioe-nb-unknown-card",
  nbBlockedCard: "ioe-nb-blocked-card",
} as const;

export const IOT_METER = {
  rvElectricity: "iom-rv-electricity",
  rvWater: "iom-rv-water",
} as const;

export const IOT_SUGGESTION = {
  pending: "ios-rv-schedule",
  accepted: "ios-rv-maintenance",
  dismissed: "ios-rv-setpoint",
} as const;
