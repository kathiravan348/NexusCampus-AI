import { z } from "zod";
import { CameraProblemSchema, CameraSchema } from "./cameras";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";

/**
 * M92 from an incident to the recorder (NEX-870, D351): which camera to look at and how the clock of its recorder
 * stood. No video, no address, and neither the visitor nor the crew is named.
 */

export const CameraIncidentKindSchema = z.enum(["bus_sos", "gate_refusal"]);
export type CameraIncidentKind = z.infer<typeof CameraIncidentKindSchema>;
export const CameraIncidentResultSchema = z.enum(["found", "not_found"]);

export const CameraIncidentCameraSchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    channel: CameraSchema.shape.channel,
    active: z.boolean(),
    recorderName: NameSchema,
    /** `changed`: the clock was wrong or corrected after the incident. `unknown`: the recorder does not tell it. */
    clock: z.enum(["known", "changed", "unknown"]),
    /** Its clock minus ours, at the last check. */
    clockOffsetSeconds: z.int().nullable(),
    /** What was wrong with this camera, or its recorder, at that moment. */
    problems: z.array(CameraProblemSchema.shape.kind.extract(["offline", "covered", "gap"])),
    /** The newest time somebody looked on the recorder. */
    check: z
      .strictObject({
        result: CameraIncidentResultSchema,
        checkedByName: NameSchema,
        checkedAt: UtcDateTimeSchema,
      })
      .nullable(),
  })
  .refine((camera) => (camera.clock === "unknown") === (camera.clockOffsetSeconds === null), {
    message: "clockOffsetSeconds is set iff the clock is told",
    path: ["clockOffsetSeconds"],
  });
export type CameraIncidentCamera = z.infer<typeof CameraIncidentCameraSchema>;

export const CameraIncidentSchema = z
  .strictObject({
    id: IdSchema,
    kind: CameraIncidentKindSchema,
    /** For `bus_sos` the time of the crew's phone. */
    at: UtcDateTimeSchema,
    /** The route of the bus, or the campus of the gate. */
    placeName: NameSchema,
    vehiclePlate: NameSchema.nullable(),
    cameras: z.array(CameraIncidentCameraSchema),
  })
  .refine((row) => (row.kind === "bus_sos") === (row.vehiclePlate !== null), {
    message: "vehiclePlate is set iff it is about a bus",
    path: ["vehiclePlate"],
  });
export type CameraIncident = z.infer<typeof CameraIncidentSchema>;

export const CameraIncidentCheckInputSchema = z.strictObject({
  incidentKind: CameraIncidentKindSchema,
  incidentId: IdSchema,
  cameraId: IdSchema,
  result: CameraIncidentResultSchema,
});
export type CameraIncidentCheckInput = z.infer<typeof CameraIncidentCheckInputSchema>;

/** Somebody looked on the recorder and says whether the moment was there. It is never changed. */
export const CameraIncidentCheckSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  institutionId: IdSchema,
  campusId: IdSchema,
  ...CameraIncidentCheckInputSchema.shape,
  staffProfileId: IdSchema,
  checkedAt: UtcDateTimeSchema,
});
export type CameraIncidentCheck = z.infer<typeof CameraIncidentCheckSchema>;
