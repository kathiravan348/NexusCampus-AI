import {
  ImportPreviewInputSchema,
  importFields,
  IsoDateSchema,
  type ImportRowIssue,
  type ImportEntity,
} from "@nexus/contracts";
import { mockDb as db } from "../db";
import { ApiFailure, ofTenant } from "../context";
import { parseFile } from "./m09Files";
import { writeRoute, readBody, json, appendAudit } from "./write";
import { own } from "./m15Writes";

const rules: Record<string, RegExp> = {
  phone: /^\+[1-9][0-9]{6,14}$/,
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
  staffEmail: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
  employeeNumber: /^[A-Z0-9][A-Z0-9-]{0,31}$/,
  employmentType: /^(permanent|fixed_term|part_time|visiting|contract)$/,
  capacity: /^[1-9][0-9]{0,3}$/,
  currency: /^[A-Z]{3}$/,
  amountMinor: /^[1-9][0-9]{0,14}$/,
  invoiceNumber: /^.{1,40}$/,
  score: /^[0-9]{1,6}(?:\.[0-9]{1,3})?$/,
  learnerNumber: /^.{1,40}$/,
};
export function issue(entity: ImportEntity, values: Record<string, string>, seen: Set<string>) {
  for (const f of importFields[entity]) {
    const name = f.replace("?", ""),
      v = values[name];
    if (!v) {
      if (f.endsWith("?")) continue;
      return [name, "required"] as const;
    }
    if (
      !(rules[name] ?? /^.{1,120}$/).test(v) ||
      /\p{Cc}/u.test(v) ||
      (name === "capacity" && Number(v) > 2000)
    )
      return [name, "invalid"] as const;
    if (
      ["dateOfBirth", "admissionDate", "startDate", "dueOn"].includes(name) &&
      (!IsoDateSchema.safeParse(v).success ||
        v < "1900-01-01" ||
        (name === "dateOfBirth" && v > new Date().toISOString().slice(0, 10)))
    )
      return [name, "invalid"] as const;
  }
  if (entity === "learner" && values["admissionDate"]! < values["dateOfBirth"]!)
    return ["admissionDate", "invalid"] as const;
  const keys =
    entity === "guardian"
      ? ["learnerNumber", "legalName", "phone"]
      : entity === "mark"
        ? ["learnerNumber", "subjectCode"]
        : entity === "staff"
          ? ["employeeNumber"]
          : entity === "enrolment"
            ? ["classCode", "academicYear"]
            : entity === "fee_balance"
              ? ["invoiceNumber"]
              : ["learnerNumber"];
  const key = JSON.stringify(keys.map((k) => values[k]!.toLowerCase()));
  if (seen.has(key)) return [keys[0]!, "duplicate"] as const;
  seen.add(key);
  return null;
}
export const fingerprints = new WeakMap<object, string>();
export async function fingerprint(content: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content))),
  ).join(".");
}
export const previewHandler = writeRoute(
  "post",
  "/import-jobs/:id/preview",
  { module: "M09", permission: "m09.import.manage" },
  async ({ request, viewer: v, params }) => {
    const profile = ofTenant(db.roleProfiles, v.tenantId).find(
      (r) => r.personId === v.personId && r.kind === "staff" && r.status === "active",
    );
    if (!profile) throw new ApiFailure("forbidden");
    const data = await readBody(request, ImportPreviewInputSchema);
    const job = own(db.importJobs, v, params["id"]);
    if (job.createdByStaffProfileId !== profile.id) throw new ApiFailure("not_found");
    const { headers, rows } = await parseFile(data.content, job.sourceFormat).catch(() => {
      throw new ApiFailure("invalid_request");
    });
    if (job.status !== "uploaded") throw new ApiFailure("conflict");
    const totalRows = rows.length;
    const { targets } = data;
    if (!targets) return json({ headers, totalRows, errorRows: null }, 200);
    const names = targets.filter((n) => n !== null);
    const fields = importFields[job.entity];
    if (
      JSON.stringify(headers) !== JSON.stringify(data.headers) ||
      targets.length !== headers.length ||
      new Set(names).size !== names.length ||
      names.some((n) => !fields.some((f) => f.replace("?", "") === n)) ||
      fields.some((f) => !f.endsWith("?") && !names.includes(f))
    )
      throw new ApiFailure("invalid_request");
    const seen = new Set<string>(),
      issues: ImportRowIssue[] = [];
    rows.forEach((row, i) => {
      const problem = issue(
        job.entity,
        Object.fromEntries(targets.flatMap((n, j) => (n ? [[n, row[j]!.trim()]] : []))),
        seen,
      );
      if (problem)
        issues.push({
          rowNumber: i + 2,
          column: problem[0],
          severity: "error",
          code: problem[1],
          messageKey: `m09.check.${problem[1]}`,
        });
    });
    const errorRows = issues.length;
    fingerprints.set(job, await fingerprint(data.content));
    db.importRowIssues[job.id] = issues;
    db.columnMappings = [
      ...db.columnMappings,
      {
        jobId: job.id,
        columns: headers.map((sourceHeader, i) => ({
          sourceHeader,
          target: targets[i] ?? null,
          transform: "trim" as const,
        })),
      },
    ];
    Object.assign(job, {
      totalRows,
      errorRows,
      validRows: totalRows - errorRows,
      status: "dry_run_ready",
      updatedAt: new Date().toISOString(),
    });
    await appendAudit(v, {
      module: "M09",
      action: "m09.importJob.checked",
      targetId: job.id,
      targetType: "importJob",
      fields: ["columns", "totalRows", "validRows", "errorRows"],
    });
    return json({ headers, totalRows, errorRows }, 200);
  },
);
