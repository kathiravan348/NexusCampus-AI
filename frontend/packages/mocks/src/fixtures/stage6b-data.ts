import * as activities from "./activities";
import * as activitiesDetails from "./activities-2";
import * as alumni from "./alumni";
import * as alumniDetails from "./alumni-2";
import * as hostel from "./hostel";
import * as hostelDetails from "./hostel-2";
import * as international from "./international";
import * as internationalDetails from "./international-2";
import * as internships from "./internships";
import * as internshipsDetails from "./internships-2";
import * as placement from "./placement";
import * as placementDetails from "./placement-2";
import * as sports from "./sports";
import * as sportsDetails from "./sports-2";
import * as trips from "./trips";
import * as tripsDetails from "./trips-2";

/** Stored Stage 6 (part 2) rows in their mock contract shapes. */
export function stage6bFixtures() {
  return {
    hostelBlocks: hostel.HOSTEL_BLOCKS,
    hostelRooms: hostel.HOSTEL_ROOMS,
    bedAllocations: hostel.BED_ALLOCATIONS,
    rollCalls: hostelDetails.ROLL_CALLS,
    rollCallMarks: hostelDetails.ROLL_CALL_MARKS,
    outPasses: hostelDetails.OUT_PASSES,
    messSubscriptions: hostelDetails.MESS_SUBSCRIPTIONS,
    allocationSuggestions: hostelDetails.ALLOCATION_SUGGESTIONS,
    campusEvents: activities.CAMPUS_EVENTS,
    clubs: activities.CLUBS,
    clubMemberships: activities.CLUB_MEMBERSHIPS,
    eventRegistrations: activitiesDetails.EVENT_REGISTRATIONS,
    houses: activitiesDetails.HOUSES,
    housePoints: activitiesDetails.HOUSE_POINTS,
    eventPlanDrafts: activitiesDetails.EVENT_PLAN_DRAFTS,
    sportTeams: sports.SPORT_TEAMS,
    sportFixtures: sports.SPORT_FIXTURES,
    matchContributions: sports.MATCH_CONTRIBUTIONS,
    trainingSessions: sportsDetails.TRAINING_SESSIONS,
    trainingAttendance: sportsDetails.TRAINING_ATTENDANCE,
    fitnessRecords: sportsDetails.FITNESS_RECORDS,
    trips: trips.TRIPS,
    tripVersions: trips.TRIP_VERSIONS,
    riskAssessments: trips.RISK_ASSESSMENTS,
    tripAiDrafts: trips.TRIP_AI_DRAFTS,
    tripConsents: tripsDetails.TRIP_CONSENTS,
    tripPayments: tripsDetails.TRIP_PAYMENTS,
    tripRollCalls: tripsDetails.TRIP_ROLL_CALLS,
    recruiters: placement.RECRUITERS,
    placementDrives: placement.PLACEMENT_DRIVES,
    placementApplications: placement.PLACEMENT_APPLICATIONS,
    placementOffers: placement.PLACEMENT_OFFERS,
    guidanceSessions: placementDetails.GUIDANCE_SESSIONS,
    resumeReviews: placementDetails.RESUME_REVIEWS,
    jobMatches: placementDetails.JOB_MATCHES,
    internships: internships.INTERNSHIPS,
    logbookEntries: internships.LOGBOOK_ENTRIES,
    employerReviews: internshipsDetails.EMPLOYER_REVIEWS,
    logbookSummaries: internshipsDetails.LOGBOOK_SUMMARIES,
    internationalProfiles: international.INTERNATIONAL_PROFILES,
    visaRecords: international.VISA_RECORDS,
    exchangeAgreements: international.EXCHANGE_AGREEMENTS,
    exchangeEnrolments: internationalDetails.EXCHANGE_ENROLMENTS,
    creditTransfers: internationalDetails.CREDIT_TRANSFERS,
    mobilityChecklists: internationalDetails.MOBILITY_CHECKLISTS,
    alumni: alumni.ALUMNI,
    alumniEvents: alumni.ALUMNI_EVENTS,
    endowmentFunds: alumni.ENDOWMENT_FUNDS,
    campaigns: alumniDetails.CAMPAIGNS,
    donations: alumniDetails.DONATIONS,
    donorSegments: alumniDetails.DONOR_SEGMENTS,
    appealDrafts: alumniDetails.APPEAL_DRAFTS,
  };
}
