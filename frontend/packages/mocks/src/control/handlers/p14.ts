import { Trust, pageSchema, type ApiErrorDetail } from "@nexus/contracts";
import { HttpResponse, http, type HttpHandler, type JsonBodyType } from "msw";
import type { z } from "zod";
import { ApiFailure, failureResponse, paginate } from "../../context";
import { applyScenario, readScenario } from "../../scenarios";
import { readStaff } from "../context";
import { controlDb } from "../db";
import { CONTROL_API_BASE, controlGet, controlOk } from "../route";

/** The public trust centre, kept by platform staff only (NEX-765, D269). */

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

const invalid = (issues: readonly z.core.$ZodIssue[]): ApiErrorDetail[] =>
  issues.map(({ path }) => ({ path: path.join("."), message: "Invalid field" }));

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiFailure("invalid_request", invalid(result.error.issues));
  return result.data;
}

function write(
  method: "post" | "patch",
  path: string,
  answer: (id: string, body: unknown) => unknown,
): HttpHandler {
  return http[method](`*${CONTROL_API_BASE}/public-trust${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      if (!readStaff(request).permissions.has("ctl.trust.manage")) {
        throw new ApiFailure("forbidden");
      }
      const row = answer(String(params["id"]), await request.json().catch(() => null));
      return HttpResponse.json(row as JsonBodyType, { status: method === "post" ? 201 : 200 });
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      throw error;
    }
  });
}

const knownParts = (codes: readonly string[]) => {
  const known = new Set(controlDb.publicStatus.components.map(({ code }) => code));
  if (!codes.every((code) => known.has(code))) {
    throw new ApiFailure("invalid_request", [{ path: "componentCodes", message: "Invalid field" }]);
  }
};

export const p14Handlers: HttpHandler[] = [
  controlGet("/public-trust/status", "ctl.trust.read", () =>
    controlOk(Trust.ServiceStatusSchema, controlDb.publicStatus),
  ),
  controlGet("/public-trust/incidents", "ctl.trust.read", ({ url, scenario }) => {
    const rows = [...controlDb.publicIncidents].sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    );
    return controlOk(
      pageSchema(Trust.StatusIncidentSchema),
      paginate(scenario === "empty" ? [] : rows, url),
    );
  }),
  controlGet("/public-trust/certificates", "ctl.trust.read", ({ url, scenario }) =>
    controlOk(
      pageSchema(Trust.CertificationSchema),
      paginate(scenario === "empty" ? [] : controlDb.publicCertificates, url),
    ),
  ),
  write("patch", "/components/:id", (code, body) => {
    const { status } = parse(Trust.ServiceStateInputSchema, body);
    const old = controlDb.publicStatus.components;
    if (!old.some((part) => part.code === code)) throw new ApiFailure("not_found");
    const components = old.map((part) => (part.code === code ? { ...part, status } : part));
    controlDb.publicStatus = Trust.ServiceStatusSchema.parse({
      generatedAt: nowIso(),
      overall: Trust.overallState(components),
      components,
    });
    return controlDb.publicStatus;
  }),
  write("post", "/incidents", (_id, body) => {
    const { message, ...input } = parse(Trust.StatusIncidentInputSchema, body);
    knownParts(input.componentCodes);
    const at = nowIso();
    const row = Trust.StatusIncidentSchema.parse({
      ...input,
      id: `trust-incident-${crypto.randomUUID()}`,
      status: "investigating",
      startedAt: at,
      resolvedAt: null,
      updates: [{ at, status: "investigating", message }],
    });
    controlDb.publicIncidents.push(row);
    return row;
  }),
  // What was published stays: an update is only ever added.
  write("post", "/incidents/:id/updates", (id, body) => {
    const input = parse(Trust.StatusIncidentUpdateInputSchema, body);
    const old = controlDb.publicIncidents.find((row) => row.id === id);
    if (!old) throw new ApiFailure("not_found");
    if (old.status === "resolved") throw new ApiFailure("conflict");
    const at = nowIso();
    const row = parse(Trust.StatusIncidentSchema, {
      ...old,
      status: input.status,
      resolvedAt: input.status === "resolved" ? at : null,
      updates: [...old.updates, { at, ...input }],
    });
    controlDb.publicIncidents = controlDb.publicIncidents.map((x) => (x.id === id ? row : x));
    return row;
  }),
  write("post", "/certificates", (_id, body) => {
    const row = parse(Trust.CertificationSchema, {
      ...parse(Trust.CertificationInputSchema, body),
      id: `trust-cert-${crypto.randomUUID()}`,
      reportFileId: null,
    });
    controlDb.publicCertificates.push(row);
    return row;
  }),
  write("patch", "/certificates/:id", (id, body) => {
    const input = parse(Trust.CertificationInputSchema, body);
    const old = controlDb.publicCertificates.find((row) => row.id === id);
    if (!old) throw new ApiFailure("not_found");
    const row = parse(Trust.CertificationSchema, {
      ...input,
      id,
      reportFileId: input.reportAccess === "none" ? null : old.reportFileId,
    });
    controlDb.publicCertificates = controlDb.publicCertificates.map((x) => (x.id === id ? row : x));
    return row;
  }),
];
