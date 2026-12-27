import type { HttpHandler } from "msw";
import { m01Handlers } from "./m01";
import { m02Handlers } from "./m02";
import { m03Handlers } from "./m03";
import { m04Handlers } from "./m04";
import { m05Handlers } from "./m05";
import { m06Handlers } from "./m06";
import { m07Handlers } from "./m07";
import { m08Handlers } from "./m08";
import { m09Handlers } from "./m09";
import { m86Handlers } from "./m86";
import { m10Handlers } from "./m10";
import { m11Handlers } from "./m11";
import { m12Handlers } from "./m12";
import { m12PublicHandlers } from "./m12-public";
import { m13Handlers } from "./m13";
import { m14Handlers } from "./m14";
import { m15Handlers } from "./m15";
import { m16Handlers } from "./m16";
import { m17Handlers } from "./m17";
import { m18Handlers } from "./m18";
import { m19Handlers } from "./m19";
import { m20Handlers } from "./m20";
import { m21Handlers } from "./m21";
import { m22Handlers } from "./m22";
import { m23Handlers } from "./m23";
import { m24Handlers } from "./m24";
import { m28Handlers } from "./m28";
import { m29Handlers } from "./m29";
import { m30Handlers } from "./m30";
import { m31Handlers } from "./m31";
import { m31AssetHandlers, m31StorageHandlers } from "./m31-assets";
import { m32Handlers } from "./m32";
import { m33Handlers } from "./m33";
import { m34Handlers } from "./m34";
import { m35Handlers } from "./m35";
import { m36Handlers } from "./m36";
import { m37Handlers } from "./m37";
import { m38Handlers } from "./m38";
import { m39Handlers } from "./m39";
import { m39CirculationHandlers } from "./m39-circulation";
import { m40Handlers } from "./m40";
import { m40DoubtHandlers } from "./m40-doubts";
import { m41Handlers } from "./m41";
import { m41BookingHandlers } from "./m41-bookings";
import { m42Handlers } from "./m42";
import { m42DecisionHandlers } from "./m42-decisions";
import { m43Handlers } from "./m43";
import { m43StoreHandlers } from "./m43-store";
import { m44AnswerHandlers } from "./m44-answers";
import { m44Handlers } from "./m44";
import { m45WriteHandlers } from "./m45-writes";
import { m45Handlers } from "./m45";
import { m46Handlers } from "./m46";
import { m47RecordHandlers } from "./m47-records";
import { m47StaffWriteHandlers } from "./m47-staff-writes";
import { m47WriteHandlers } from "./m47-writes";
import { m47Handlers } from "./m47";
import { m48WriteHandlers } from "./m48-writes";
import { m48Handlers } from "./m48";
import { m49WriteHandlers } from "./m49-writes";
import { m49Handlers } from "./m49";
import { m50ReviewWriteHandlers } from "./m50-review-writes";
import { m50WriteHandlers } from "./m50-writes";
import { m50Handlers } from "./m50";
import { m51WriteHandlers } from "./m51-writes";
import { m51Handlers } from "./m51";
import { m57WriteHandlers } from "./m57-writes";
import { m57Handlers } from "./m57";
import { m58OrderWriteHandlers } from "./m58-order-writes";
import { m58WriteHandlers } from "./m58-writes";
import { m58Handlers } from "./m58";
import { m59Handlers } from "./m59";
import { m59WriteHandlers } from "./m59-writes";
import { m63WriteHandlers } from "./m63-writes";
import { m63Handlers } from "./m63";
import { m71WriteHandlers } from "./m71-writes";
import { m71Handlers } from "./m71";
import { m72WriteHandlers } from "./m72-writes";
import { m72Handlers } from "./m72";
import { m83Handlers, m83WriteHandlers } from "./m83";
import { m84Handlers } from "./m84";
import { m87WriteHandlers } from "./m87-writes";
import { m87Handlers } from "./m87";
import { m88WriteHandlers } from "./m88-writes";
import { m88Handlers } from "./m88";
import { m89WriteHandlers } from "./m89-writes";
import { m89Handlers } from "./m89";
import { m90PolicyWriteHandlers } from "./m90-policy-writes";
import { m90WriteHandlers } from "./m90-writes";
import { m90Handlers } from "./m90";
import { m91Handlers, m91StorageHandlers } from "./m91";
import { gatePickupHandlers } from "./gate-pickup";
import { m60Handlers } from "./m60";
import { m60PhotoHandlers, m60StorageHandlers } from "./m60-photos";
import { m60WriteHandlers } from "./m60-writes";
import { m85Handlers } from "./m85";
import { m85RollWriteHandlers } from "./m85-roll-writes";
import { m85WriteHandlers } from "./m85-writes";
import { m61Handlers } from "./m61";
import { m61CareWriteHandlers } from "./m61-care-writes";
import { m61WriteHandlers } from "./m61-writes";
import { m62WriteHandlers } from "./m62-writes";
import { m62CaseWriteHandlers } from "./m62-case-writes";
import { m62Handlers } from "./m62";
import { m56Handlers } from "./m56";
import { m56WriteHandlers } from "./m56-writes";
import { m56CardWriteHandlers } from "./m56-card-writes";
import { m54Handlers } from "./m54";
import { m54WriteHandlers } from "./m54-writes";
import { m54TillWriteHandlers } from "./m54-till-writes";
import { m54RefundHandlers } from "./m54-refunds";
import { m52WriteHandlers } from "./m52-writes";
import { clearanceHandlers } from "./m52-clearance";
import { busMessageHandlers } from "./m52-family";
import { pickupHandlers } from "./m52-pickup";
import { transferHandlers } from "./m52-transfer";
import { crewHandlers } from "./m52-crew";
import { leaderHandlers } from "./m52-leaders";
import { dutyHandlers } from "./m52-duties";
import { dailyTripsHandler } from "./m52-daily";
import { m52TripStatusHandlers } from "./m52-trip-status";
import { m52TripWriteHandlers } from "./m52-trip-writes";
import { attentionHandlers } from "./attention";
import { childrenHandlers } from "./children";
import { figuresHandlers } from "./figures";
import { myNumbersHandlers } from "./my-numbers";
import { busMapHandlers } from "./bus-map";
import { positionHandlers } from "./position-sources";
import { m52Handlers } from "./m52";
import { m53WriteHandlers } from "./m53-writes";
import { m53BoarderWriteHandlers } from "./m53-boarder-writes";
import { m53Handlers } from "./m53";
import { m55Handlers } from "./m55";
import { m55WriteHandlers } from "./m55-writes";
import { m55TillWriteHandlers } from "./m55-till-writes";
import { m64WriteHandlers } from "./m64-writes";
import { m64TicketWriteHandlers } from "./m64-ticket-writes";
import { m64Handlers } from "./m64";
import { m65WriteHandlers } from "./m65-writes";
import { m65TrainingWriteHandlers } from "./m65-training-writes";
import { m65Handlers } from "./m65";
import { m66WriteHandlers } from "./m66-writes";
import { m66FamilyWriteHandlers } from "./m66-family-writes";
import { m66RefundHandlers } from "./m66-refunds";
import { m66RiskWriteHandlers } from "./m66-risk-writes";
import { m66GroupsHandlers } from "./m66-groups";
import { m66StaysHandlers } from "./m66-stays";
import { m66MovementsHandlers } from "./m66-movements";
import { m66TravelHandlers } from "./m66-travel";
import { m66OccasionsHandlers } from "./m66-occasions";
import { m66ReadinessHandlers } from "./m66-readiness";
import { m66JourneyHandlers } from "./m66-journey";
import { m66Handlers } from "./m66";
import { m67Handlers } from "./m67";
import { m67WriteHandlers } from "./m67-writes";
import { m67LearnerWriteHandlers } from "./m67-learner-writes";
import { m68WriteHandlers } from "./m68-writes";
import { m68LogbookWriteHandlers } from "./m68-logbook-writes";
import { m68Handlers } from "./m68";
import { m73Handlers } from "./m73";
import { m73WriteHandlers } from "./m73-writes";
import { m74DashboardHandlers } from "./m74-dashboards";
import { m74SharingHandlers } from "./m74-sharing";
import { m74AnalysisHandlers } from "./m74-analysis";
import { m74WriteHandlers } from "./m74-writes";
import { m74Handlers } from "./m74";
import { connectorSetupHandlers } from "./connector-setup";
import { m75Handlers } from "./m75";
import { m75HubWriteHandlers } from "./m75-hub-writes";
import { m75WriteHandlers } from "./m75-writes";
import { m76Handlers } from "./m76";
import { m76WriteHandlers } from "./m76-writes";
import { m77Handlers } from "./m77";
import { m77ReleaseHandlers } from "./m77-releases";
import { m77WriteHandlers } from "./m77-writes";
import { m78Handlers } from "./m78";
import { m78PageHandlers } from "./m78-pages";
import { m78WriteHandlers } from "./m78-writes";
import { m79Handlers } from "./m79";
import { m79WriteHandlers } from "./m79-writes";
import { deviceAdapterHandlers } from "./device-adapter";
import { trialHandlers } from "./reader-trial";
import { readerDutyHandlers } from "./reader-duties";
import { readerHandlers } from "./reader-results";
import { m80Handlers } from "./m80";
import { m80WriteHandlers } from "./m80-writes";
import { m81Handlers } from "./m81";
import { m81ReportHandlers } from "./m81-reports";
import { m81WriteHandlers } from "./m81-writes";
import { m82Handlers } from "./m82";
import { m92Handlers } from "./m92";
import { m92ViewerHandlers } from "./m92-viewers";
import { m92IncidentHandlers } from "./m92-incidents";
import { m92ViewingHandlers } from "./m92-viewings";
import { m69WriteHandlers } from "./m69-writes";
import { m69MobilityWriteHandlers } from "./m69-mobility-writes";
import { m69Handlers } from "./m69";
import { m70Handlers } from "./m70";
import { m70WriteHandlers } from "./m70-writes";
import { m70GivingWriteHandlers } from "./m70-giving-writes";
import { m70OutreachWriteHandlers } from "./m70-outreach-writes";

export { API_BASE } from "./route";
export { DemoTenantEntrySchema, TenantResponseSchema } from "./m01";
export type { DemoTenantEntry, TenantResponse } from "./m01";
export { MeResponseSchema } from "./m02";
export type { MeResponse } from "./m02";
export { EffectiveThemeSchema, ThemeResponseSchema } from "./m03";
export type { EffectiveTheme, ThemeResponse } from "./m03";

/** Mock API handlers, grouped by module. */
export const handlers: HttpHandler[] = [
  ...m01Handlers,
  ...m02Handlers,
  ...m03Handlers,
  ...m04Handlers,
  ...m05Handlers,
  ...m06Handlers,
  ...m07Handlers,
  ...m08Handlers,
  ...m09Handlers,
  ...m86Handlers,
  ...m10Handlers,
  ...m11Handlers,
  ...m12Handlers,
  ...m12PublicHandlers,
  ...m13Handlers,
  ...m14Handlers,
  ...m15Handlers,
  ...m16Handlers,
  ...m17Handlers,
  ...m18Handlers,
  ...m19Handlers,
  ...m20Handlers,
  ...m21Handlers,
  ...m22Handlers,
  ...m23Handlers,
  ...m24Handlers,
  ...m28Handlers,
  ...m29Handlers,
  ...m30Handlers,
  ...m31Handlers,
  ...m31AssetHandlers,
  ...m32Handlers,
  ...m33Handlers,
  ...m34Handlers,
  ...m35Handlers,
  ...m36Handlers,
  ...m37Handlers,
  ...m38Handlers,
  ...m39Handlers,
  ...m39CirculationHandlers,
  ...m40Handlers,
  ...m40DoubtHandlers,
  ...m41Handlers,
  ...m41BookingHandlers,
  ...m42Handlers,
  ...m42DecisionHandlers,
  ...m43Handlers,
  ...m43StoreHandlers,
  ...m44AnswerHandlers,
  ...m44Handlers,
  ...m45WriteHandlers,
  ...m45Handlers,
  ...m46Handlers,
  ...m47StaffWriteHandlers,
  ...m47RecordHandlers,
  ...m47WriteHandlers,
  ...m47Handlers,
  ...m48WriteHandlers,
  ...m48Handlers,
  ...m49WriteHandlers,
  ...m49Handlers,
  ...m50ReviewWriteHandlers,
  ...m50WriteHandlers,
  ...m50Handlers,
  ...m51WriteHandlers,
  ...m51Handlers,
  ...m57WriteHandlers,
  ...m57Handlers,
  ...m58OrderWriteHandlers,
  ...m58WriteHandlers,
  ...m58Handlers,
  ...m59Handlers,
  ...m59WriteHandlers,
  ...m63WriteHandlers,
  ...m63Handlers,
  ...m71WriteHandlers,
  ...m71Handlers,
  ...m72WriteHandlers,
  ...m72Handlers,
  ...m83Handlers,
  ...m84Handlers,
  ...m87WriteHandlers,
  ...m87Handlers,
  ...m88WriteHandlers,
  ...m88Handlers,
  ...m89WriteHandlers,
  ...m89Handlers,
  ...m90WriteHandlers,
  ...m90PolicyWriteHandlers,
  ...m90Handlers,
  ...m91Handlers,
  ...m91StorageHandlers,
  ...m31StorageHandlers,
  ...m83WriteHandlers,
  ...m60PhotoHandlers,
  ...m60StorageHandlers,
  ...m60WriteHandlers,
  ...gatePickupHandlers,
  ...m60Handlers,
  ...m85WriteHandlers,
  ...m85RollWriteHandlers,
  ...m85Handlers,
  ...m61WriteHandlers,
  ...m61CareWriteHandlers,
  ...m61Handlers,
  ...m62WriteHandlers,
  ...m62CaseWriteHandlers,
  ...m62Handlers,
  ...m56WriteHandlers,
  ...m56CardWriteHandlers,
  ...m56Handlers,
  ...m54WriteHandlers,
  ...m54TillWriteHandlers,
  ...m54RefundHandlers,
  ...m54Handlers,
  ...m52WriteHandlers,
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
  ...attentionHandlers,
  ...figuresHandlers,
  ...myNumbersHandlers,
  ...childrenHandlers,
  ...busMapHandlers,
  ...positionHandlers,
  ...m52Handlers,
  ...m53WriteHandlers,
  ...m53BoarderWriteHandlers,
  ...m53Handlers,
  ...m55WriteHandlers,
  ...m55TillWriteHandlers,
  ...m55Handlers,
  ...m64WriteHandlers,
  ...m64TicketWriteHandlers,
  ...m64Handlers,
  ...m65WriteHandlers,
  ...m65TrainingWriteHandlers,
  ...m65Handlers,
  ...m66WriteHandlers,
  ...m66FamilyWriteHandlers,
  ...m66RefundHandlers,
  ...m66RiskWriteHandlers,
  ...m66GroupsHandlers,
  ...m66StaysHandlers,
  ...m66MovementsHandlers,
  ...m66TravelHandlers,
  ...m66OccasionsHandlers,
  ...m66ReadinessHandlers,
  ...m66JourneyHandlers,
  ...m66Handlers,
  ...m67WriteHandlers,
  ...m67LearnerWriteHandlers,
  ...m67Handlers,
  ...m68WriteHandlers,
  ...m68LogbookWriteHandlers,
  ...m68Handlers,
  ...m69WriteHandlers,
  ...m69MobilityWriteHandlers,
  ...m69Handlers,
  ...m70WriteHandlers,
  ...m70GivingWriteHandlers,
  ...m70OutreachWriteHandlers,
  ...m70Handlers,
  ...m73Handlers,
  ...m73WriteHandlers,
  ...m74DashboardHandlers,
  ...m74SharingHandlers,
  ...m74AnalysisHandlers,
  ...m74WriteHandlers,
  ...m74Handlers,
  ...connectorSetupHandlers,
  ...m75Handlers,
  ...m75WriteHandlers,
  ...m75HubWriteHandlers,
  ...m76Handlers,
  ...m76WriteHandlers,
  ...m77Handlers,
  ...m77WriteHandlers,
  ...m77ReleaseHandlers,
  ...m78Handlers,
  ...m78WriteHandlers,
  ...m78PageHandlers,
  ...m79Handlers,
  ...m79WriteHandlers,
  ...deviceAdapterHandlers,
  ...trialHandlers,
  ...readerDutyHandlers,
  ...readerHandlers,
  ...m80Handlers,
  ...m80WriteHandlers,
  ...m81Handlers,
  ...m81WriteHandlers,
  ...m81ReportHandlers,
  ...m82Handlers,
  ...m92Handlers,
  ...m92ViewerHandlers,
  ...m92ViewingHandlers,
  ...m92IncidentHandlers,
];
