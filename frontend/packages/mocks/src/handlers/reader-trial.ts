import {
  ReaderTrialSchema,
  pageSchema,
  IsoDateSchema,
  type AttendanceMark,
} from "@nexus/contracts";
import { entitled, ApiFailure, ofTenant } from "../context";
import { mockDb as db } from "../db";
import { get, list, found } from "./route";
import { allowedAt } from "./m02Granting";
import { rota } from "./reader-duties";
import { assigned } from "./reader-results";
export const trialHandlers = [
  get("/reader-trial", { module: "M80", permission: "m80.reader.supervise" }, (ctx) => {
    const v = ctx.viewer,
      t = v.tenantId;
    const rights = ["m17.attendance.read", "m13.learner.read"];
    if (!entitled(t, "M17") || !entitled(t, "M13") || !rights.every((k) => v.permissions.has(k)))
      throw new ApiFailure("forbidden");
    const d = found(
      ofTenant(db.iotDevices, t).find((x) => x.id === ctx.url.searchParams.get("deviceId")),
    );
    const duty = found(rota(v, d)).row;
    if (!duty.mine) throw new ApiFailure("not_found");
    const first = IsoDateSchema.safeParse(ctx.url.searchParams.get("first")).data;
    if (!first) throw new ApiFailure("invalid_request");
    const end = Date.parse(first) + 7 * 86400000;
    const rows = (assigned.get(d) ?? []).flatMap((l) => {
      const student = ofTenant(db.learners, t).find(
        (p) => p.roleProfileId === l.profileId && p.retentionState === "active",
      );
      const person = duty.people.find((p) => p.id === l.id);
      if (!student || !person) return [];
      const days = new Map<string, AttendanceMark[]>();
      for (const s of ofTenant(db.attendanceSessions, t)) {
        if (
          s.status === "open" ||
          s.mode !== "daily" ||
          s.date < first ||
          Date.parse(s.date) >= end ||
          s.date < l.startsOn ||
          s.date > l.endsOn
        )
          continue;
        const group = ofTenant(db.classGroups, t).find((g) => g.id === s.classGroupId);
        if (!group || !rights.every((k) => allowedAt(v, k, group.institutionId, group.campusId)))
          continue;
        if (
          !ofTenant(db.enrolments, t).some(
            (e) =>
              e.learnerId === student.id &&
              e.classGroupId === group.id &&
              e.effectiveFrom <= s.date &&
              (!e.effectiveTo || e.effectiveTo >= s.date),
          )
        )
          continue;
        const last = ofTenant(db.attendanceMarks, t)
          .filter(
            (m) => m.method === "manual" && m.sessionId === s.id && m.learnerId === student.id,
          )
          .sort((a, b) => Date.parse(a.markedAt) - Date.parse(b.markedAt))
          .at(-1);
        if (last) days.set(s.date, [...(days.get(s.date) ?? []), last]);
      }
      return [...days].map(([day, items]) =>
        ReaderTrialSchema.parse({
          day,
          linkId: l.id,
          name: person.name,
          marks: items.map((m) => m.status),
          taps: [],
          repeated: false,
          finding: items.some((m) => m.status === "present" || m.status === "late")
            ? "missed"
            : "agree",
        }),
      );
    });
    return list(
      ctx,
      rows.sort((a, b) => a.day.localeCompare(b.day) || a.linkId.localeCompare(b.linkId)),
      pageSchema(ReaderTrialSchema),
    );
  }),
];
