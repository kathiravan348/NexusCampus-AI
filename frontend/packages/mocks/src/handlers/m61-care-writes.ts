import {
  AllergyInputSchema,
  AllergySchema,
  AllergyUpdateInputSchema,
  HealthIncidentInputSchema,
  HealthIncidentSchema,
  ImmunisationInputSchema,
  ImmunisationSchema,
} from "@nexus/contracts";
import { tenantDate } from "../context";
import { mockDb } from "../db";
import {
  RECORD_HEALTH,
  healthId,
  healthInput,
  invalidHealthInput,
  ownHealthRow,
  writeM61,
  type HealthWriteContext,
} from "./m61-writes";
import { found } from "./route";
import { checkHealthFile, m61FileHandlers } from "./m61-files";

function addAllergy(ctx: HealthWriteContext) {
  const input = healthInput(AllergyInputSchema, ctx.raw);
  if (!ownHealthRow(mockDb.learners, ctx, input.learnerId)) throw invalidHealthInput("learnerId");

  checkHealthFile(ctx.tenantId, input.learnerId, input.emergencyPlanFileId, "allergy_plan");
  const now = ctx.now.toISOString();
  const row = healthInput(AllergySchema, {
    ...input,
    id: healthId("allergy"),
    tenantId: ctx.tenantId,
    verifiedByStaffProfileId: ctx.staffProfileId,
    createdAt: now,
    updatedAt: now,
  });
  return {
    status: 201,
    row,
    targetType: "allergy",
    fields: Object.keys(row),
    apply: () => mockDb.allergies.push(row),
  } as const;
}

function updateAllergy(ctx: HealthWriteContext, id: string | undefined) {
  const allergies = mockDb.allergies;
  const allergy = found(ownHealthRow(allergies, ctx, id));
  const input = healthInput(AllergyUpdateInputSchema, ctx.raw);
  if (input.emergencyPlanFileId !== allergy.emergencyPlanFileId) {
    checkHealthFile(ctx.tenantId, allergy.learnerId, input.emergencyPlanFileId, "allergy_plan");
  }
  const row = healthInput(AllergySchema, {
    ...allergy,
    ...input,
    verifiedByStaffProfileId: ctx.staffProfileId,
    updatedAt: ctx.now.toISOString(),
  });
  return {
    status: 200,
    row,
    targetType: "allergy",
    fields: [...Object.keys(input), "verifiedByStaffProfileId", "updatedAt"],
    apply: () => {
      allergies[allergies.indexOf(allergy)] = row;
    },
  } as const;
}

function addImmunisation(ctx: HealthWriteContext) {
  const input = healthInput(ImmunisationInputSchema, ctx.raw);
  if (!ownHealthRow(mockDb.learners, ctx, input.learnerId)) throw invalidHealthInput("learnerId");
  checkHealthFile(ctx.tenantId, input.learnerId, input.evidenceFileId, "immunisation_evidence");
  if (input.givenOn > tenantDate(ctx.tenantId, ctx.now)) throw invalidHealthInput("givenOn");

  const row = healthInput(ImmunisationSchema, {
    ...input,
    id: healthId("immunisation"),
    tenantId: ctx.tenantId,
    recordedByStaffProfileId: ctx.staffProfileId,
    createdAt: ctx.now.toISOString(),
  });
  return {
    status: 201,
    row,
    targetType: "immunisation",
    fields: Object.keys(row),
    apply: () => mockDb.immunisations.push(row),
  } as const;
}

function reportIncident(ctx: HealthWriteContext) {
  const input = healthInput(HealthIncidentInputSchema, ctx.raw);
  if (!ownHealthRow(mockDb.campuses, ctx, input.campusId)) throw invalidHealthInput("campusId");
  const learner = ownHealthRow(mockDb.learners, ctx, input.learnerId);
  if (!learner) throw invalidHealthInput("learnerId");
  if (
    input.emergencyEventId !== null &&
    !ownHealthRow(mockDb.emergencyEvents, ctx, input.emergencyEventId)
  ) {
    throw invalidHealthInput("emergencyEventId");
  }
  if (input.clinicVisitId !== null) {
    const visit = ownHealthRow(mockDb.clinicVisits, ctx, input.clinicVisitId);
    const profile = ownHealthRow(mockDb.roleProfiles, ctx, visit?.patientRefId);
    if (visit?.patientKind !== "learner" || profile?.personId !== learner.personId) {
      throw invalidHealthInput("clinicVisitId");
    }
  }

  const row = healthInput(HealthIncidentSchema, {
    ...input,
    id: healthId("health-incident"),
    tenantId: ctx.tenantId,
    reportedByStaffProfileId: ctx.staffProfileId,
    createdAt: ctx.now.toISOString(),
  });
  return {
    status: 201,
    row,
    targetType: "healthIncident",
    fields: Object.keys(row),
    apply: () => mockDb.healthIncidents.push(row),
  } as const;
}

export const m61CareWriteHandlers = [
  writeM61("post", "/allergies", [RECORD_HEALTH], "required", addAllergy),
  writeM61("patch", "/allergies/:id", [RECORD_HEALTH], "required", updateAllergy),
  writeM61("post", "/immunisations", [RECORD_HEALTH], "required", addImmunisation),
  writeM61("post", "/health-incidents", [RECORD_HEALTH], "required", reportIncident),
  ...m61FileHandlers,
];
