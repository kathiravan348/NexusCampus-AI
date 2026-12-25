import {
  IssuedDocumentReadSchema,
  IssuedDocumentRevokeInputSchema,
  IssuedDocumentSchema,
  pageSchema,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import { ApiFailure, entitled, failureResponse, ofTenant, readViewer } from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { familyLearnerIds, readLearnerFilter } from "./m18";
import { m23IssueHandler } from "./m23Issue";
import { m23PrintHandlers } from "./m23Prints";
import { learnersAt } from "./places";
import { API_BASE, found, get, list } from "./route";

const M = { module: "M23" } as const;
const READ = "m23.documents.read";
const ISSUE = "m23.documents.issue";

export const m23Handlers = [
  m23IssueHandler,
  ...m23PrintHandlers,
  get("/issued-documents", M, (ctx) => {
    const { viewer } = ctx;
    const family = viewer.permissions.has(READ) ? null : familyLearnerIds(viewer);
    const reach = family ?? learnersAt(viewer, READ);
    const learnerId = readLearnerFilter(ctx, reach);
    const documents = ofTenant(mockDb.issuedDocuments, viewer.tenantId).filter(
      (row) =>
        (row.learnerId === null ? family === null : reach.has(row.learnerId)) &&
        (learnerId === null || row.learnerId === learnerId),
    );
    const visible =
      family === null ? documents : documents.map((row) => ({ ...row, revokedReason: null }));
    return list(ctx, visible, pageSchema(IssuedDocumentReadSchema));
  }),
  http.post(`*${API_BASE}/issued-documents/:id/revoke`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const viewer = readViewer(request);
      if (!entitled(viewer.tenantId, "M23")) throw new ApiFailure("module_disabled");
      if (!viewer.permissions.has(ISSUE)) throw new ApiFailure("forbidden");

      const body: unknown = await request.json().catch(() => undefined);
      const document = found(
        ofTenant(mockDb.issuedDocuments, viewer.tenantId).find((row) => row.id === params["id"]),
      );
      if (document.learnerId && !learnersAt(viewer, ISSUE).has(document.learnerId)) {
        throw new ApiFailure("not_found");
      }
      if (document.revoked) {
        throw new ApiFailure("conflict", [{ path: "revoked", message: "conflict" }]);
      }
      const parsed = IssuedDocumentRevokeInputSchema.safeParse(body);
      if (!parsed.success) {
        throw new ApiFailure("invalid_request", [{ path: "reason", message: "invalid_request" }]);
      }
      const updated = IssuedDocumentSchema.parse({
        ...document,
        revoked: true,
        revokedReason: parsed.data.reason,
      });
      Object.assign(document, updated);
      return HttpResponse.json(updated);
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      throw error;
    }
  }),
];
