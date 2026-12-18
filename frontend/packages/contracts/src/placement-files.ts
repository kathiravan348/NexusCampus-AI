import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { SignedUploadFormSchema } from "./portfolios";

const FileIdSchema = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/);
export const PlacementFileKindSchema = z.enum(["resume", "offer_letter"]);
export type PlacementFileKind = z.infer<typeof PlacementFileKindSchema>;

const metadata = {
  kind: PlacementFileKindSchema,
  applicationId: IdSchema.nullable(),
  contentType: z.literal("application/pdf"),
  sizeBytes: z
    .int()
    .min(1)
    .max(5 * 1024 * 1024),
};
function validateApplication(
  value: { kind: PlacementFileKind; applicationId: string | null },
  ctx: z.RefinementCtx,
) {
  if ((value.kind === "offer_letter") !== (value.applicationId !== null))
    ctx.addIssue({ code: "custom", path: ["applicationId"], message: "Invalid application" });
}

export const PlacementFileUploadRequestSchema = z
  .strictObject({ ...metadata, sha256: z.string().regex(/^[a-f0-9]{64}$/) })
  .superRefine(validateApplication);
export type PlacementFileUploadRequest = z.infer<typeof PlacementFileUploadRequestSchema>;
export const PlacementFileUploadSchema = z.strictObject({
  fileId: FileIdSchema,
  upload: SignedUploadFormSchema,
});
export type PlacementFileUpload = z.infer<typeof PlacementFileUploadSchema>;
export const PlacementFileSchema = z
  .strictObject({
    ...metadata,
    id: FileIdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    uploadedByProfileId: IdSchema,
    completedAt: UtcDateTimeSchema,
  })
  .superRefine(validateApplication);
export type PlacementFile = z.infer<typeof PlacementFileSchema>;
