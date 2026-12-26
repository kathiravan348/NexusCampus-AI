import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

/**
 * M92 camera contracts (NEX-865, D311 (5), D346). Video stays on the school's own recorder. No shape here holds an
 * address, a user name, a password, a picture or a link to one. No right lets a person watch: only somebody who was
 * chosen by name may, for the cameras, days and hours that were chosen.
 */

const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const ClockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "Must be HH:MM (24-hour)" });

/** Places a camera may be in. */
export const CameraPlaceKindSchema = z.enum([
  "entrance",
  "corridor",
  "outdoor",
  "hall",
  "classroom",
  "vehicle",
]);
export type CameraPlaceKind = z.infer<typeof CameraPlaceKindSchema>;

/** Places where a camera is always refused, whoever asks. */
export const PRIVATE_PLACE_KINDS = [
  "toilet",
  "changing_area",
  "sick_room",
  "counselling_room",
] as const;

const owned = {
  id: IdSchema,
  tenantId: IdSchema,
  institutionId: IdSchema,
  campusId: IdSchema,
};

/** A recorder of the school. Only the server knows how to reach it. */
export const CameraRecorderSchema = z.strictObject({
  ...owned,
  name: NameSchema,
  protocol: z.enum(["onvif", "rtsp"]),
  active: z.boolean(),
  createdAt: UtcDateTimeSchema,
});
export type CameraRecorder = z.infer<typeof CameraRecorderSchema>;

export const CameraSchema = z
  .strictObject({
    ...owned,
    recorderId: IdSchema,
    /** Number of the camera on its recorder. */
    channel: z.int().min(1).max(512),
    name: NameSchema,
    placeKind: CameraPlaceKindSchema,
    /** The room (M16) of a classroom camera, or the vehicle (M52) of a bus camera; otherwise null. */
    placeId: IdSchema.nullable(),
    active: z.boolean(),
    createdAt: UtcDateTimeSchema,
  })
  .refine(
    (camera) => ["classroom", "vehicle"].includes(camera.placeKind) === (camera.placeId !== null),
    { message: "placeId is set iff the place is a classroom or a vehicle", path: ["placeId"] },
  );
export type Camera = z.infer<typeof CameraSchema>;

/** One person who may watch: which cameras, on which days, at what hours. Ending it works at once. */
export const CameraViewerSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    staffProfileId: IdSchema,
    cameraIds: z.array(IdSchema).min(1).max(100).refine(isUnique, "Each camera once"),
    /** ISO weekdays, Monday = 1. */
    weekdays: z.array(z.int().min(1).max(7)).min(1).max(7).refine(isUnique, "Each day once"),
    startTime: ClockTimeSchema,
    endTime: ClockTimeSchema,
    from: IsoDateSchema,
    to: IsoDateSchema,
    chosenByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    endedAt: UtcDateTimeSchema.nullable(),
  })
  .superRefine((viewer, ctx) => {
    if (viewer.endTime <= viewer.startTime) issue(ctx, "endTime", "Must be after startTime");
    if (viewer.to < viewer.from) issue(ctx, "to", "Must not be before from");
    if (viewer.chosenByStaffProfileId === viewer.staffProfileId)
      issue(ctx, "staffProfileId", "Nobody chooses themselves");
  });
export type CameraViewer = z.infer<typeof CameraViewerSchema>;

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
