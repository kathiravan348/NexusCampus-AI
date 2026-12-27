import { z } from "zod";
import { CameraPlaceKindSchema } from "./cameras";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

/** M92 who may watch, and the log of viewings (NEX-865, NEX-868, D311 (5), D349). */

const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const ClockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "Must be HH:MM (24-hour)" });

const owned = {
  id: IdSchema,
  tenantId: IdSchema,
  institutionId: IdSchema,
  campusId: IdSchema,
};

/**
 * The school says that its local rules allow watching classrooms (NEX-868, D349). Without one in force classrooms are
 * locked. `basis` says in the school's own words what was checked.
 */
export const CameraClassroomRuleSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  institutionId: IdSchema,
  basis: z.string().trim().min(1).max(500),
  confirmedByStaffProfileId: IdSchema,
  confirmedAt: UtcDateTimeSchema,
  endedAt: UtcDateTimeSchema.nullable(),
});
export type CameraClassroomRule = z.infer<typeof CameraClassroomRuleSchema>;

export const CameraClassroomRuleInputSchema = z.strictObject({
  institutionId: IdSchema,
  basis: CameraClassroomRuleSchema.shape.basis,
  rulesChecked: z.literal(true),
  /** Staff, families and learners were told that cameras are in use. */
  peopleTold: z.literal(true),
});
export type CameraClassroomRuleInput = z.infer<typeof CameraClassroomRuleInputSchema>;

/** A choice lasts this many days at most; then the person is chosen again (D349). */
export const CAMERA_VIEWER_MAX_DAYS = 366;
const choice = {
  staffProfileId: IdSchema,
  cameraIds: z.array(IdSchema).min(1).max(100).refine(isUnique, "Each camera once"),
  /** ISO weekdays, Monday = 1. */
  weekdays: z.array(z.int().min(1).max(7)).min(1).max(7).refine(isUnique, "Each day once"),
  startTime: ClockTimeSchema,
  endTime: ClockTimeSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
};

function checkChoice(
  viewer: { startTime: string; endTime: string; from: string; to: string },
  ctx: z.RefinementCtx,
): void {
  if (viewer.endTime <= viewer.startTime) issue(ctx, "endTime", "Must be after startTime");
  const days = (Date.parse(viewer.to) - Date.parse(viewer.from)) / 86_400_000;
  if (days < 0) issue(ctx, "to", "Must not be before from");
  if (days > CAMERA_VIEWER_MAX_DAYS) issue(ctx, "to", "Too long");
}

export const CameraViewerInputSchema = z.strictObject(choice).superRefine(checkChoice);
export type CameraViewerInput = z.infer<typeof CameraViewerInputSchema>;

const viewer = {
  ...owned,
  ...choice,
  chosenByStaffProfileId: IdSchema,
  createdAt: UtcDateTimeSchema,
  endedAt: UtcDateTimeSchema.nullable(),
};
function checkViewer(
  row: Parameters<typeof checkChoice>[0] & {
    staffProfileId: string;
    chosenByStaffProfileId: string;
  },
  ctx: z.RefinementCtx,
): void {
  checkChoice(row, ctx);
  if (row.chosenByStaffProfileId === row.staffProfileId)
    issue(ctx, "staffProfileId", "Nobody chooses themselves");
}

/** One person who may watch: which cameras of one campus, on which days, at what hours. Ending it works at once. */
export const CameraViewerSchema = z.strictObject(viewer).superRefine(checkViewer);
export type CameraViewer = z.infer<typeof CameraViewerSchema>;

/** As the list shows it. `qualifies`: the roles of the person still allow every camera of the choice. */
export const CameraViewerEntrySchema = z
  .strictObject({
    ...viewer,
    staffName: NameSchema,
    chosenByName: NameSchema,
    qualifies: z.boolean(),
  })
  .superRefine(checkViewer);
export type CameraViewerEntry = z.infer<typeof CameraViewerEntrySchema>;

/** What the form offers at the places of the person who asks. */
export const CameraViewerChoicesSchema = z.strictObject({
  institutions: z.array(
    z.strictObject({
      id: IdSchema,
      name: NameSchema,
      /** The confirmation in force; null: classrooms are locked. */
      rule: CameraClassroomRuleSchema.nullable(),
      confirmedByName: NameSchema.nullable(),
      mayChange: z.boolean(),
    }),
  ),
  campuses: z.array(z.strictObject({ id: IdSchema, name: NameSchema, institutionId: IdSchema })),
  cameras: z.array(
    z.strictObject({
      id: IdSchema,
      name: NameSchema,
      campusId: IdSchema,
      placeKind: CameraPlaceKindSchema,
      active: z.boolean(),
    }),
  ),
  /** Staff whose roles allow it, with the campuses for cameras outside classrooms and for classroom cameras. */
  people: z.array(
    z.strictObject({
      staffProfileId: IdSchema,
      name: NameSchema,
      campusIds: z.array(IdSchema),
      classroomCampusIds: z.array(IdSchema),
    }),
  ),
});
export type CameraViewerChoices = z.infer<typeof CameraViewerChoicesSchema>;

/** For everybody at the school: in which kinds of places cameras are in use. No camera, room or bus is named. */
export const CameraNoticeSchema = z.strictObject({
  campuses: z.array(
    z.strictObject({ name: NameSchema, places: z.array(CameraPlaceKindSchema).min(1) }),
  ),
});
export type CameraNotice = z.infer<typeof CameraNoticeSchema>;

export const CameraViewingEndSchema = z.enum(["closed", "access_ended", "hours_over", "lost"]);
export type CameraViewingEnd = z.infer<typeof CameraViewingEndSchema>;

/** Append-only log: who watched which camera, and when. */
export const CameraViewingSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    cameraId: IdSchema,
    viewerId: IdSchema,
    staffProfileId: IdSchema,
    startedAt: UtcDateTimeSchema,
    endedAt: UtcDateTimeSchema.nullable(),
    endReason: CameraViewingEndSchema.nullable(),
  })
  .superRefine((viewing, ctx) => {
    if ((viewing.endedAt === null) !== (viewing.endReason === null))
      issue(ctx, "endReason", "endReason is set iff the viewing has ended");
    if (viewing.endedAt !== null && Date.parse(viewing.endedAt) < Date.parse(viewing.startedAt))
      issue(ctx, "endedAt", "Must be at or after startedAt");
  });
export type CameraViewing = z.infer<typeof CameraViewingSchema>;
