import {
  VisitorBadgeSchema,
  VisitorPassSchema,
  VisitorPhotoUploadRequestSchema,
  VisitorPhotoUploadSchema,
  type VisitorPass,
  type VisitorPhotoUploadRequest,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { parseMultipart, sha256Hex } from "./m61-file-store";
import {
  MANAGE,
  input,
  invalid,
  own,
  post,
  type WriteContext,
  type WriteResult,
} from "./m60-writes";
import { found, get } from "./route";

/** M60 visitor photos and the badge view (D126, D280). Pictures live in memory only and go with a reset. */

const ORIGIN = "https://storage.invalid/m60";
const VISITOR = { module: "M60", permission: "m60.visitor.read" } as const;

interface Photo {
  readonly passId: string;
  readonly declared: VisitorPhotoUploadRequest;
  readonly token: string;
  bytes?: Uint8Array;
  type?: string;
  used?: boolean;
}

interface PhotoState {
  readonly photos: Map<string, Photo>;
  readonly links: Map<string, { readonly fileId: string; readonly expiresAt: number }>;
}

const states = new WeakMap<object, PhotoState>();
function photoState(): PhotoState {
  let state = states.get(mockDb.visitorPasses);
  if (!state) {
    state = { photos: new Map(), links: new Map() };
    states.set(mockDb.visitorPasses, state);
  }
  return state;
}

const inMinutes = (minutes: number) => Date.now() + minutes * 60_000;

function openPass(ctx: WriteContext, id: unknown): VisitorPass {
  const pass = found(own(mockDb.visitorPasses, ctx, id));
  if (pass.status !== "pre_registered" && pass.status !== "checked_in")
    throw new ApiFailure("conflict");
  return pass;
}

function setPhoto(ctx: WriteContext, pass: VisitorPass, photoFileId: string | null): WriteResult {
  if (pass.photoFileId !== null) photoState().photos.delete(pass.photoFileId);
  const next = VisitorPassSchema.parse({
    ...pass,
    photoFileId,
    updatedAt: ctx.now.toISOString(),
  });
  mockDb.visitorPasses[mockDb.visitorPasses.indexOf(pass)] = next;
  return { status: 200, body: next };
}

function startUpload(ctx: WriteContext, id: unknown): WriteResult {
  const pass = openPass(ctx, id);
  const declared = input(VisitorPhotoUploadRequestSchema, ctx.raw);
  const fileId = crypto.randomUUID();
  const token = crypto.randomUUID();
  photoState().photos.set(fileId, { passId: pass.id, declared, token });
  const upload = {
    url: `${ORIGIN}/uploads/${token}`,
    fields: { "Content-Type": declared.contentType },
    expiresAt: new Date(inMinutes(15)).toISOString(),
  };
  return { status: 201, body: VisitorPhotoUploadSchema.parse({ fileId, upload }) };
}

async function completeUpload(
  ctx: WriteContext,
  id: unknown,
  fileId: unknown,
): Promise<WriteResult> {
  const pass = found(own(mockDb.visitorPasses, ctx, id));
  const photo = photoState().photos.get(String(fileId));
  if (photo?.passId !== pass.id) throw new ApiFailure("not_found");
  if (pass.photoFileId === fileId) return { status: 200, body: pass };
  openPass(ctx, id);
  if (!photo.bytes) throw new ApiFailure("conflict");
  const wrong: string[] = [];
  if (photo.bytes.byteLength !== photo.declared.sizeBytes) wrong.push("sizeBytes");
  if (photo.type !== photo.declared.contentType) wrong.push("contentType");
  if ((await sha256Hex(photo.bytes)) !== photo.declared.sha256) wrong.push("sha256");
  if (wrong.length) {
    delete photo.bytes;
    throw invalid(wrong);
  }
  photo.used = true;
  return setPhoto(ctx, openPass(ctx, id), String(fileId));
}

/** Allowed after the visit too: a visitor may ask for it at any time. */
function removePhoto(ctx: WriteContext, id: unknown): WriteResult {
  const pass = found(own(mockDb.visitorPasses, ctx, id));
  if (pass.photoFileId === null) throw new ApiFailure("conflict");
  return setPhoto(ctx, pass, null);
}

const noStore = { headers: { "Cache-Control": "no-store" } };

export const m60PhotoHandlers = [
  post("/visitor-passes/:id/photos/uploads", MANAGE, startUpload),
  post("/visitor-passes/:id/photos/:fileId/complete", MANAGE, completeUpload),
  post("/visitor-passes/:id/photo/remove", MANAGE, removePhoto),
  get("/visitor-passes/:id/photo", VISITOR, ({ viewer, params }) => {
    const pass = found(own(mockDb.visitorPasses, viewer, params["id"]));
    const fileId = found(pass.photoFileId ?? undefined);
    const token = crypto.randomUUID();
    const expiresAt = inMinutes(5);
    photoState().links.set(token, { fileId, expiresAt });
    const link = { url: `${ORIGIN}/files/${token}`, expiresAt: new Date(expiresAt).toISOString() };
    return HttpResponse.json(link, noStore);
  }),
  get("/visitor-passes/:id/badge", VISITOR, ({ viewer, params }) => {
    const pass = found(own(mockDb.visitorPasses, viewer, params["id"]));
    if (pass.status !== "checked_in") throw new ApiFailure("conflict");
    const campus = found(own(mockDb.campuses, viewer, pass.campusId));
    const institution = found(own(mockDb.institutions, viewer, campus.institutionId));
    const host = own(mockDb.roleProfiles, viewer, pass.hostStaffProfileId);
    const person = host ? own(mockDb.people, viewer, host.personId) : undefined;
    const badge = VisitorBadgeSchema.parse({
      passId: pass.id,
      institutionName: institution.name,
      campusName: campus.name,
      visitorName: pass.visitorName,
      organisation: pass.organisation,
      kind: pass.kind,
      hostName: person?.legalName ?? null,
      badgeNumber: pass.badgeNumber,
      validUntil: pass.expectedTo,
    });
    return HttpResponse.json(badge, noStore);
  }),
];

/** The signed links lead to the object store, outside the Campus API. */
export const m60StorageHandlers = [
  http.post(`${ORIGIN}/uploads/:token`, async ({ request, params }) => {
    const photo = [...photoState().photos.values()].find((row) => row.token === params["token"]);
    if (!photo || photo.used) return new HttpResponse(null, { status: 403 });
    const parsed = await parseMultipart(request);
    if (!parsed?.file) return new HttpResponse(null, { status: 400 });
    photo.bytes = parsed.file.bytes;
    photo.type = parsed.file.contentType;
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${ORIGIN}/files/:token`, ({ params }) => {
    const state = photoState();
    const link = state.links.get(String(params["token"]));
    if (!link || link.expiresAt <= Date.now()) return new HttpResponse(null, { status: 403 });
    const photo = state.photos.get(link.fileId);
    if (!photo?.bytes) return new HttpResponse(null, { status: 404 });
    return new HttpResponse(new Uint8Array(photo.bytes), {
      headers: { "Content-Type": photo.declared.contentType, "Cache-Control": "no-store" },
    });
  }),
];
