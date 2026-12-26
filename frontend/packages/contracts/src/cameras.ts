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
  /** The address and the sign-in are saved. They are never in an answer. */
  accessSaved: z.boolean(),
  /** The last check (NEX-867, D348); null until there was one. */
  health: z.enum(["ok", "unreachable", "sign_in_refused"]).nullable(),
  checkedAt: UtcDateTimeSchema.nullable(),
  /** Its clock minus ours. */
  clockOffsetSeconds: z.int().nullable(),
  /** What the recorder tells about. Anything else is unknown, never fine. */
  reports: z.array(z.enum(["clock", "signal", "picture", "recording"])),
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

/** Something that is or was wrong: with the recorder itself (`cameraId` null) or with one camera (NEX-867). */
export const CameraProblemSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    campusId: IdSchema,
    recorderId: IdSchema,
    cameraId: IdSchema.nullable(),
    kind: z.enum(["offline", "sign_in", "clock", "covered", "gap"]),
    startedAt: UtcDateTimeSchema,
    endedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    (problem) =>
      (problem.cameraId === null
        ? ["offline", "sign_in", "clock"]
        : ["offline", "covered", "gap"]
      ).includes(problem.kind),
    { message: "This kind belongs to a recorder or to a camera", path: ["kind"] },
  );
export type CameraProblem = z.infer<typeof CameraProblemSchema>;

/** Names for the list and the choices of the forms, at the places of the person who asks. */
export const CameraPlacesSchema = z.strictObject({
  campuses: z.array(z.strictObject({ id: IdSchema, name: NameSchema })),
  /** `usable`: a camera may be added here. Rooms of the kind "other" and closed rooms are not. */
  rooms: z.array(
    z.strictObject({
      id: IdSchema,
      name: NameSchema,
      institutionId: IdSchema,
      campusId: IdSchema.nullable(),
      usable: z.boolean(),
    }),
  ),
  vehicles: z.array(z.strictObject({ id: IdSchema, plate: NameSchema, usable: z.boolean() })),
});
export type CameraPlaces = z.infer<typeof CameraPlacesSchema>;

/** A plain private IPv4 address. A name could later lead elsewhere, and a public address is not the school's. */
const OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const PRIVATE_IPV4 = new RegExp(
  `^(10\\.${OCTET}|172\\.(1[6-9]|2\\d|3[01])|192\\.168)\\.${OCTET}\\.${OCTET}$`,
);

export const RecorderAccessInputSchema = z.strictObject({
  address: z.string().regex(PRIVATE_IPV4, { message: "Must be a private address" }),
  port: z.int().min(1).max(65_535),
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});
export type RecorderAccessInput = z.infer<typeof RecorderAccessInputSchema>;

const ShortNameSchema = NameSchema.max(100);
export const CameraRecorderInputSchema = z.strictObject({
  campusId: IdSchema,
  name: ShortNameSchema,
  protocol: CameraRecorderSchema.shape.protocol,
  access: RecorderAccessInputSchema,
});
export type CameraRecorderInput = z.infer<typeof CameraRecorderInputSchema>;

/** `access: null` keeps the saved address and sign-in. */
export const CameraRecorderChangeInputSchema = z.strictObject({
  name: ShortNameSchema,
  active: z.boolean(),
  access: RecorderAccessInputSchema.nullable(),
});
export type CameraRecorderChangeInput = z.infer<typeof CameraRecorderChangeInputSchema>;

export const CameraInputSchema = z
  .strictObject({
    recorderId: IdSchema,
    channel: z.int().min(1).max(512),
    name: ShortNameSchema,
    placeKind: CameraPlaceKindSchema,
    placeId: IdSchema.nullable(),
    /** The person who adds it says that it shows no private place (D347). */
    noPrivateView: z.literal(true),
  })
  .refine(
    (camera) => ["classroom", "vehicle"].includes(camera.placeKind) === (camera.placeId !== null),
    { message: "placeId is set iff the place is a classroom or a vehicle", path: ["placeId"] },
  );
export type CameraInput = z.infer<typeof CameraInputSchema>;

/** The place of a camera never changes: switch it off and add it again (D347). */
export const CameraChangeInputSchema = z.strictObject({
  name: ShortNameSchema,
  active: z.boolean(),
});
export type CameraChangeInput = z.infer<typeof CameraChangeInputSchema>;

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
