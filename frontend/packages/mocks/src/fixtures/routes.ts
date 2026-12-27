import type { HttpHandler } from "msw";
import { attentionHandlers } from "../handlers/attention";
import { childrenHandlers } from "../handlers/children";
import { figuresHandlers } from "../handlers/figures";
import { myNumbersHandlers } from "../handlers/my-numbers";
import { m29Handlers } from "../handlers/m29";
import { m30Handlers } from "../handlers/m30";
import { m31Handlers } from "../handlers/m31";
import { m31AssetHandlers } from "../handlers/m31-assets";
import { m32Handlers } from "../handlers/m32";
import { m33Handlers } from "../handlers/m33";
import { m34Handlers } from "../handlers/m34";
import { m35Handlers } from "../handlers/m35";
import { m36Handlers } from "../handlers/m36";
import { m37Handlers } from "../handlers/m37";
import { m38Handlers } from "../handlers/m38";
import { m39Handlers } from "../handlers/m39";
import { m39CirculationHandlers } from "../handlers/m39-circulation";
import { m40Handlers } from "../handlers/m40";
import { m40DoubtHandlers } from "../handlers/m40-doubts";
import { m41Handlers } from "../handlers/m41";
import { m41BookingHandlers } from "../handlers/m41-bookings";
import { m42Handlers } from "../handlers/m42";
import { m42DecisionHandlers } from "../handlers/m42-decisions";
import { m43Handlers } from "../handlers/m43";
import { m43StoreHandlers } from "../handlers/m43-store";
import { m44Handlers } from "../handlers/m44";
import { m44AnswerHandlers } from "../handlers/m44-answers";
import { m45Handlers } from "../handlers/m45";
import { m45WriteHandlers } from "../handlers/m45-writes";
import { m46Handlers } from "../handlers/m46";
import { m47Handlers } from "../handlers/m47";
import { m47WriteHandlers } from "../handlers/m47-writes";
import { m47RecordHandlers } from "../handlers/m47-records";
import { m47StaffWriteHandlers } from "../handlers/m47-staff-writes";
import { m48Handlers } from "../handlers/m48";
import { m48WriteHandlers } from "../handlers/m48-writes";
import { m49Handlers } from "../handlers/m49";
import { m49WriteHandlers } from "../handlers/m49-writes";
import { m50Handlers } from "../handlers/m50";
import { m50WriteHandlers } from "../handlers/m50-writes";
import { m50ReviewWriteHandlers } from "../handlers/m50-review-writes";
import { m51Handlers } from "../handlers/m51";
import { m51WriteHandlers } from "../handlers/m51-writes";
import { m57Handlers } from "../handlers/m57";
import { m57WriteHandlers } from "../handlers/m57-writes";
import { m58Handlers } from "../handlers/m58";
import { m58WriteHandlers } from "../handlers/m58-writes";
import { m58OrderWriteHandlers } from "../handlers/m58-order-writes";
import { m59Handlers } from "../handlers/m59";
import { m59WriteHandlers } from "../handlers/m59-writes";
import { m63Handlers } from "../handlers/m63";
import { m63WriteHandlers } from "../handlers/m63-writes";
import { m71Handlers } from "../handlers/m71";
import { m71WriteHandlers } from "../handlers/m71-writes";
import { m72Handlers } from "../handlers/m72";
import { m72WriteHandlers } from "../handlers/m72-writes";
import { m73Handlers } from "../handlers/m73";
import { m73WriteHandlers } from "../handlers/m73-writes";
import { m74Handlers } from "../handlers/m74";
import { m74DashboardHandlers } from "../handlers/m74-dashboards";
import { m74SharingHandlers } from "../handlers/m74-sharing";
import { m74AnalysisHandlers } from "../handlers/m74-analysis";
import { m74WriteHandlers } from "../handlers/m74-writes";
import { connectorSetupHandlers } from "../handlers/connector-setup";
import { m75Handlers } from "../handlers/m75";
import { m75HubWriteHandlers } from "../handlers/m75-hub-writes";
import { m75WriteHandlers } from "../handlers/m75-writes";
import { m76Handlers } from "../handlers/m76";
import { m76WriteHandlers } from "../handlers/m76-writes";
import { m77Handlers } from "../handlers/m77";
import { m77ReleaseHandlers } from "../handlers/m77-releases";
import { m77WriteHandlers } from "../handlers/m77-writes";
import { m78Handlers } from "../handlers/m78";
import { m78PageHandlers } from "../handlers/m78-pages";
import { m78WriteHandlers } from "../handlers/m78-writes";
import { m79Handlers } from "../handlers/m79";
import { m79WriteHandlers } from "../handlers/m79-writes";
import { deviceAdapterHandlers } from "../handlers/device-adapter";
import { trialHandlers } from "../handlers/reader-trial";
import { readerDutyHandlers } from "../handlers/reader-duties";
import { readerHandlers } from "../handlers/reader-results";
import { m80Handlers } from "../handlers/m80";
import { m80WriteHandlers } from "../handlers/m80-writes";
import { m81Handlers } from "../handlers/m81";
import { m81ReportHandlers } from "../handlers/m81-reports";
import { m81WriteHandlers } from "../handlers/m81-writes";
import { m82Handlers } from "../handlers/m82";
import { m92Handlers } from "../handlers/m92";
import { m92ViewerHandlers } from "../handlers/m92-viewers";
import { m92IncidentHandlers } from "../handlers/m92-incidents";
import { m92ViewingHandlers } from "../handlers/m92-viewings";
import { m87Handlers } from "../handlers/m87";
import { m87WriteHandlers } from "../handlers/m87-writes";
import { m88Handlers } from "../handlers/m88";
import { m88WriteHandlers } from "../handlers/m88-writes";
import { m89Handlers } from "../handlers/m89";
import { m89WriteHandlers } from "../handlers/m89-writes";
import { m90Handlers } from "../handlers/m90";
import { m90WriteHandlers } from "../handlers/m90-writes";
import { m90PolicyWriteHandlers } from "../handlers/m90-policy-writes";
import { m91Handlers } from "../handlers/m91";
import { m60PhotoHandlers } from "../handlers/m60-photos";
import { m60WriteHandlers } from "../handlers/m60-writes";
import { gatePickupHandlers } from "../handlers/gate-pickup";
import { m60Handlers } from "../handlers/m60";
import { m85RollWriteHandlers } from "../handlers/m85-roll-writes";
import { m85WriteHandlers } from "../handlers/m85-writes";
import { m85Handlers } from "../handlers/m85";
import { m61CareWriteHandlers } from "../handlers/m61-care-writes";
import { m61WriteHandlers } from "../handlers/m61-writes";
import { m61Handlers } from "../handlers/m61";
import { m62CaseWriteHandlers } from "../handlers/m62-case-writes";
import { m62WriteHandlers } from "../handlers/m62-writes";
import { m62Handlers } from "../handlers/m62";
import { m56CardWriteHandlers } from "../handlers/m56-card-writes";
import { m56WriteHandlers } from "../handlers/m56-writes";
import { m56Handlers } from "../handlers/m56";
import { m54TillWriteHandlers } from "../handlers/m54-till-writes";
import { m54RefundHandlers } from "../handlers/m54-refunds";
import { m54WriteHandlers } from "../handlers/m54-writes";
import { m54Handlers } from "../handlers/m54";
import { m55TillWriteHandlers } from "../handlers/m55-till-writes";
import { m55WriteHandlers } from "../handlers/m55-writes";
import { m55Handlers } from "../handlers/m55";
import { clearanceHandlers } from "../handlers/m52-clearance";
import { busMessageHandlers } from "../handlers/m52-family";
import { pickupHandlers } from "../handlers/m52-pickup";
import { transferHandlers } from "../handlers/m52-transfer";
import { crewHandlers } from "../handlers/m52-crew";
import { leaderHandlers } from "../handlers/m52-leaders";
import { dutyHandlers } from "../handlers/m52-duties";
import { dailyTripsHandler } from "../handlers/m52-daily";
import { m52TripStatusHandlers } from "../handlers/m52-trip-status";
import { m52TripWriteHandlers } from "../handlers/m52-trip-writes";
import { m52WriteHandlers } from "../handlers/m52-writes";
import { busMapHandlers } from "../handlers/bus-map";
import { positionHandlers } from "../handlers/position-sources";
import { m52Handlers } from "../handlers/m52";
import { storageHandlers } from "../handlers/m61-file-store";
import { m53BoarderWriteHandlers } from "../handlers/m53-boarder-writes";
import { m53WriteHandlers } from "../handlers/m53-writes";
import { m53Handlers } from "../handlers/m53";
import { m64TicketWriteHandlers } from "../handlers/m64-ticket-writes";
import { m64WriteHandlers } from "../handlers/m64-writes";
import { m64Handlers } from "../handlers/m64";
import { m65TrainingWriteHandlers } from "../handlers/m65-training-writes";
import { m65WriteHandlers } from "../handlers/m65-writes";
import { m65Handlers } from "../handlers/m65";
import { m66FamilyWriteHandlers } from "../handlers/m66-family-writes";
import { m66RefundHandlers } from "../handlers/m66-refunds";
import { m66RiskWriteHandlers } from "../handlers/m66-risk-writes";
import { m66WriteHandlers } from "../handlers/m66-writes";
import { m66GroupsHandlers } from "../handlers/m66-groups";
import { m66StaysHandlers } from "../handlers/m66-stays";
import { m66MovementsHandlers } from "../handlers/m66-movements";
import { m66TravelHandlers } from "../handlers/m66-travel";
import { m66OccasionsHandlers } from "../handlers/m66-occasions";
import { m66ReadinessHandlers } from "../handlers/m66-readiness";
import { m66JourneyHandlers } from "../handlers/m66-journey";
import { m66Handlers } from "../handlers/m66";
import { storageHandlers as m66StorageHandlers } from "../handlers/m66-file-store";
import { m67LearnerWriteHandlers } from "../handlers/m67-learner-writes";
import { m67WriteHandlers } from "../handlers/m67-writes";
import { m67Handlers } from "../handlers/m67";
import { storageHandlers as m67StorageHandlers } from "../handlers/m67-file-store";
import { m68LogbookWriteHandlers } from "../handlers/m68-logbook-writes";
import { m68WriteHandlers } from "../handlers/m68-writes";
import { m68Handlers } from "../handlers/m68";
import { m69MobilityWriteHandlers } from "../handlers/m69-mobility-writes";
import { m69WriteHandlers } from "../handlers/m69-writes";
import { m69Handlers } from "../handlers/m69";
import { storageHandlers as m69StorageHandlers } from "../handlers/m69-file-store";
import { m70GivingWriteHandlers } from "../handlers/m70-giving-writes";
import { m70OutreachWriteHandlers } from "../handlers/m70-outreach-writes";
import { m70WriteHandlers } from "../handlers/m70-writes";
import { m70Handlers } from "../handlers/m70";
import { API_BASE } from "../handlers/route";

// m33-attempts.ts, m39-write.ts and m58-match.ts supply helpers without registering their own routes.
const MODULE_HANDLERS = {
  M29: m29Handlers,
  M30: m30Handlers,
  M31: [...m31Handlers, ...m31AssetHandlers],
  M32: m32Handlers,
  M33: m33Handlers,
  M34: m34Handlers,
  M35: m35Handlers,
  M36: m36Handlers,
  M37: m37Handlers,
  M38: m38Handlers,
  M39: [...m39Handlers, ...m39CirculationHandlers],
  M40: [...m40Handlers, ...m40DoubtHandlers],
  M41: [...m41Handlers, ...m41BookingHandlers],
  M42: [...m42Handlers, ...m42DecisionHandlers],
  M43: [...m43Handlers, ...m43StoreHandlers],
  M44: [...m44AnswerHandlers, ...m44Handlers],
  M45: [...m45WriteHandlers, ...m45Handlers],
  M46: m46Handlers,
  M91: m91Handlers,
  M47: [...m47Handlers, ...m47WriteHandlers, ...m47StaffWriteHandlers, ...m47RecordHandlers],
  M48: [...m48Handlers, ...m48WriteHandlers],
  M49: [...m49Handlers, ...m49WriteHandlers],
  M50: [...m50Handlers, ...m50WriteHandlers, ...m50ReviewWriteHandlers],
  M51: [...m51Handlers, ...m51WriteHandlers],
  M57: [...m57Handlers, ...m57WriteHandlers],
  M58: [...m58Handlers, ...m58WriteHandlers, ...m58OrderWriteHandlers],
  M59: [...m59Handlers, ...m59WriteHandlers],
  M63: [...m63Handlers, ...m63WriteHandlers],
  M71: [...m71Handlers, ...m71WriteHandlers],
  M72: [...m72Handlers, ...m72WriteHandlers],
  M87: [...m87Handlers, ...m87WriteHandlers],
  M88: [...m88Handlers, ...m88WriteHandlers],
  M89: [...m89Handlers, ...m89WriteHandlers],
  M90: [...m90Handlers, ...m90WriteHandlers, ...m90PolicyWriteHandlers],
  M60: [...m60PhotoHandlers, ...m60WriteHandlers, ...gatePickupHandlers, ...m60Handlers],
  M85: [...m85RollWriteHandlers, ...m85WriteHandlers, ...m85Handlers],
  M61: [
    // Care writes include file handlers; signed object-store requests are outside the Campus API.
    ...m61CareWriteHandlers.filter((handler) => !storageHandlers.includes(handler)),
    ...m61WriteHandlers,
    ...m61Handlers,
  ],
  M62: [
    ...m62CaseWriteHandlers.filter(
      (handler) => !String(handler.info.path).startsWith("https://storage.invalid/"),
    ),
    ...m62WriteHandlers,
    ...m62Handlers,
  ],
  M56: [...m56CardWriteHandlers, ...m56WriteHandlers, ...m56Handlers],
  M54: [...m54TillWriteHandlers, ...m54RefundHandlers, ...m54WriteHandlers, ...m54Handlers],
  M55: [...m55TillWriteHandlers, ...m55WriteHandlers, ...m55Handlers],
  M52: [
    ...clearanceHandlers,
    ...busMessageHandlers,
    ...pickupHandlers,
    ...transferHandlers,
    ...crewHandlers,
    ...leaderHandlers,
    ...dutyHandlers,
    dailyTripsHandler,
    ...m52TripStatusHandlers,
    ...m52TripWriteHandlers,
    ...m52WriteHandlers,
    ...attentionHandlers,
    ...figuresHandlers,
    ...myNumbersHandlers,
    ...childrenHandlers,
    ...busMapHandlers,
    ...positionHandlers,
    ...m52Handlers,
  ],
  M53: [...m53BoarderWriteHandlers, ...m53WriteHandlers, ...m53Handlers],
  M64: [...m64TicketWriteHandlers, ...m64WriteHandlers, ...m64Handlers],
  M65: [...m65TrainingWriteHandlers, ...m65WriteHandlers, ...m65Handlers],
  M66: [
    ...m66FamilyWriteHandlers.filter((handler) => !m66StorageHandlers.includes(handler)),
    ...m66RefundHandlers,
    ...m66RiskWriteHandlers,
    ...m66WriteHandlers,
    ...m66GroupsHandlers,
    ...m66StaysHandlers,
    ...m66MovementsHandlers,
    ...m66TravelHandlers,
    ...m66OccasionsHandlers,
    ...m66ReadinessHandlers,
    ...m66JourneyHandlers,
    ...m66Handlers,
  ],
  M67: [
    ...m67LearnerWriteHandlers.filter((handler) => !m67StorageHandlers.includes(handler)),
    ...m67WriteHandlers,
    ...m67Handlers,
  ],
  M68: [...m68LogbookWriteHandlers, ...m68WriteHandlers, ...m68Handlers],
  M69: [
    ...m69MobilityWriteHandlers,
    ...m69WriteHandlers.filter((handler) => !m69StorageHandlers.includes(handler)),
    ...m69Handlers,
  ],
  M70: [
    ...m70GivingWriteHandlers,
    ...m70OutreachWriteHandlers,
    ...m70WriteHandlers,
    ...m70Handlers,
  ],
  M73: [...m73WriteHandlers, ...m73Handlers],
  M74: [
    ...m74DashboardHandlers,
    ...m74SharingHandlers,
    ...m74AnalysisHandlers,
    ...m74WriteHandlers,
    ...m74Handlers,
  ],
  M75: [...m75HubWriteHandlers, ...m75WriteHandlers, ...connectorSetupHandlers, ...m75Handlers],
  M76: [...m76WriteHandlers, ...m76Handlers],
  M77: [...m77ReleaseHandlers, ...m77WriteHandlers, ...m77Handlers],
  M78: [...m78PageHandlers, ...m78WriteHandlers, ...m78Handlers],
  M79: [...m79WriteHandlers, ...m79Handlers],
  M80: [
    ...m80WriteHandlers,
    ...deviceAdapterHandlers,
    ...trialHandlers,
    ...readerDutyHandlers,
    ...readerHandlers,
    ...m80Handlers,
  ],
  M81: [...m81ReportHandlers, ...m81WriteHandlers, ...m81Handlers],
  M82: [...m82Handlers],
  M92: [...m92Handlers, ...m92ViewerHandlers, ...m92ViewingHandlers, ...m92IncidentHandlers],
} satisfies Record<string, readonly HttpHandler[]>;

type RouteModule = keyof typeof MODULE_HANDLERS;
const MODULES = Object.keys(MODULE_HANDLERS) as RouteModule[];

export function mockRoutes(modules: readonly RouteModule[] = MODULES) {
  const routes = new Map<string, { module: RouteModule; method: string; path: string }>();
  const prefix = `*${API_BASE}/`;
  for (const module of modules) {
    for (const { info } of MODULE_HANDLERS[module]) {
      if (
        typeof info.method !== "string" ||
        typeof info.path !== "string" ||
        !info.path.startsWith(prefix)
      ) {
        throw new Error(`${module}: unexpected mock API route ${info.header}`);
      }
      const method = info.method.toUpperCase();
      const path = info.path.slice(prefix.length - 1).replace(/:(\w+)/g, "{$1}");
      routes.set(`${module} ${method} ${path}`, { module, method, path });
    }
  }
  return [...routes]
    .sort(([first], [second]) => first.localeCompare(second, "en"))
    .map(([, route]) => route);
}

export function mockRoutesJson(): string {
  return `${JSON.stringify(mockRoutes(), null, 2)}\n`;
}
