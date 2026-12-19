import * as canteen from "./canteen";
import * as canteenDetails from "./canteen-2";
import * as emergency from "./emergency";
import * as emergencyDetails from "./emergency-2";
import * as health from "./health";
import * as healthDetails from "./health-2";
import * as shop from "./shop";
import * as shopDetails from "./shop-2";
import * as transport from "./transport";
import * as transportDetails from "./transport-2";
import * as visitors from "./visitors-gate";
import * as visitorsDetails from "./visitors-gate-2";
import * as wallet from "./wallet";
import * as walletDetails from "./wallet-2";
import * as wellbeing from "./wellbeing";
import * as wellbeingDetails from "./wellbeing-2";

/** Rows stored by the Stage 6 (part 1) backend seed, in their mock contract shape. */
export function stage6Fixtures() {
  return {
    visitorPasses: visitors.VISITOR_PASSES,
    gateLogEntries: visitorsDetails.GATE_LOG_ENTRIES,
    gateRestrictions: visitorsDetails.GATE_RESTRICTIONS,
    emergencyEvents: emergency.EMERGENCY_EVENTS,
    emergencyBroadcasts: emergency.EMERGENCY_BROADCASTS,
    musterEntries: emergencyDetails.MUSTER_ENTRIES,
    reunifications: emergencyDetails.REUNIFICATIONS,
    crisisLogEntries: emergencyDetails.CRISIS_LOG_ENTRIES,
    emergencyAiDrafts: emergency.EMERGENCY_AI_DRAFTS,
    clinicVisits: health.CLINIC_VISITS,
    allergies: health.ALLERGIES,
    immunisations: health.IMMUNISATIONS,
    medicationOrders: healthDetails.MEDICATION_ORDERS,
    medicationAdministrations: healthDetails.MEDICATION_ADMINISTRATIONS,
    healthIncidents: healthDetails.HEALTH_INCIDENTS,
    behaviourPoints: wellbeing.BEHAVIOUR_POINTS,
    behaviourIncidents: wellbeing.BEHAVIOUR_INCIDENTS,
    counsellingSessions: wellbeingDetails.COUNSELLING_SESSIONS,
    safeguardingCases: wellbeingDetails.SAFEGUARDING_CASES,
    safeguardingChronology: wellbeingDetails.SAFEGUARDING_CHRONOLOGY,
    riskSignals: wellbeingDetails.RISK_SIGNALS,
    campusCards: wallet.CAMPUS_CARDS,
    wallets: wallet.WALLETS,
    walletEntries: wallet.WALLET_ENTRIES,
    topUps: walletDetails.TOP_UPS,
    spendingLimits: walletDetails.SPENDING_LIMITS,
    accessTaps: walletDetails.ACCESS_TAPS,
    menuItems: canteen.MENU_ITEMS,
    dailyMenus: canteen.DAILY_MENUS,
    mealPlans: canteen.MEAL_PLANS,
    preOrders: canteenDetails.PRE_ORDERS,
    posSales: canteenDetails.POS_SALES,
    demandForecasts: canteenDetails.DEMAND_FORECASTS,
    shopProducts: shop.SHOP_PRODUCTS,
    shopVariants: shop.SHOP_VARIANTS,
    shopOrders: shopDetails.SHOP_ORDERS,
    shopSales: shopDetails.SHOP_SALES,
    restockSuggestions: shopDetails.RESTOCK_SUGGESTIONS,
    transportRoutes: transport.TRANSPORT_ROUTES,
    vehicles: transport.VEHICLES,
    driverAssignments: transport.DRIVER_ASSIGNMENTS,
    stopAssignments: transport.STOP_ASSIGNMENTS,
    transportTrips: transportDetails.TRANSPORT_TRIPS,
    vehiclePositions: transportDetails.VEHICLE_POSITIONS,
    boardingScans: transportDetails.BOARDING_SCANS,
    delayAlerts: transportDetails.DELAY_ALERTS,
    routeSuggestions: transportDetails.ROUTE_SUGGESTIONS,
  };
}
