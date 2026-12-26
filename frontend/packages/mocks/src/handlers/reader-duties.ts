import {
  DutyChangeSchema,
  ReaderDutySchema,
  pageSchema,
  type IotDevice,
  type ReaderDuty,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, permissionsOf, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { assigned } from "./reader-results";
import { get, list, found } from "./route";
import { onlineWrite, ownRow } from "./online-write";
import { newId } from "./write";
import { allowedAt } from "./m02Granting";
const right = { module: "M80", permission: "m80.reader.supervise" } as const;
type State = { holder: string; backups: string[]; recent: ReaderDuty["recent"] };
const history = new WeakMap<IotDevice, State>();
export function rota(v: Viewer, d: IotDevice) {
  const links = assigned.get(d);
  if (!links?.length || d.status !== "active") return;
  const profiles = ofTenant(mockDb.roleProfiles, v.tenantId);
  const subjects = links.map((l) => ownRow(profiles, v, l.profileId));
  if (!subjects.every((p) => allowedAt(v, right.permission, p.institutionId, p.campusId))) return;
  const manage = subjects.every((p) =>
    allowedAt(v, "m80.devices.manage", p.institutionId, p.campusId),
  );
  const day = tenantDate(v.tenantId);
  const staff = profiles.filter(
    (p) =>
      p.kind === "staff" &&
      p.status === "active" &&
      p.effectiveFrom <= day &&
      (!p.effectiveTo || p.effectiveTo >= day) &&
      subjects.every(
        (s) => s.institutionId === p.institutionId && (!p.campusId || s.campusId === p.campusId),
      ) &&
      ofTenant(mockDb.users, v.tenantId).some(
        (u) =>
          u.personId === p.personId &&
          u.status === "active" &&
          permissionsOf(u.id).has(right.permission),
      ),
  );
  const me = staff.find((p) => p.personId === v.personId)?.id;
  const prev = history.get(d);
  const mine = !!me && me === prev?.holder;
  const canTake = !!me && !!prev?.backups.includes(me);
  if (!manage && !mine && !canTake) return;
  const candidates = staff.map((p) => ({
    id: p.id,
    name: ownRow(mockDb.people, v, p.personId).legalName,
  }));
  const people = links.map((l, i) => ({
    id: l.id,
    name: ownRow(mockDb.people, v, subjects[i]!.personId).legalName,
  }));
  return {
    me,
    row: ReaderDutySchema.parse({
      deviceId: d.id,
      name: d.name,
      version: prev?.recent[0]?.version ?? 0,
      holder: candidates.find((p) => p.id === prev?.holder) ?? null,
      backups: candidates.filter((p) => prev?.backups.includes(p.id)),
      candidates: manage ? candidates : [],
      mine,
      canTake,
      manage,
      people: mine ? people : [],
      scans: [],
      recent: (prev?.recent ?? []).map((item) => (mine ? item : { ...item, subject: null })),
    }),
  };
}
export const readerDutyHandlers = [
  get("/reader-duties", right, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.iotDevices, ctx.viewer.tenantId).flatMap(
        (d) => rota(ctx.viewer, d)?.row ?? [],
      ),
      pageSchema(ReaderDutySchema),
    ),
  ),
  onlineWrite("post", "/reader-duties", right, ({ viewer, input }) => {
    const data = input(DutyChangeSchema);
    const d = ownRow(mockDb.iotDevices, viewer, data.deviceId);
    const { me, row } = found(rota(viewer, d));
    if (row.version !== data.version) throw new ApiFailure("conflict");
    const { targetId, action, day } = data;
    let holder = history.get(d)?.holder;
    let backups = history.get(d)?.backups ?? [];
    if (action === "assign") {
      if (!row.manage) throw new ApiFailure("forbidden");
      holder = targetId;
      backups = data.backups ?? [];
      if (![holder, ...backups].every((id) => row.candidates.some((c) => c.id === id)))
        throw new ApiFailure("conflict");
    } else if (action === "handover" || action === "takeover") {
      if (
        action === "handover"
          ? !row.mine || !row.backups.some((p) => p.id === targetId)
          : !row.canTake
      )
        throw new ApiFailure("forbidden");
      const next = action === "handover" ? targetId : me;
      backups = holder ? [holder, ...backups.filter((id) => id !== next)] : [];
      holder = next;
    } else {
      if (!row.mine) throw new ApiFailure("forbidden");
      const l = assigned.get(d)?.find((p) => p.id === data.linkId);
      if (
        !day ||
        !l ||
        day < l.startsOn ||
        day > l.endsOn ||
        day > tenantDate(viewer.tenantId) ||
        action === "wrong"
      )
        throw new ApiFailure("conflict");
    }
    const item = {
      id: newId("rd"),
      action,
      version: data.version + 1,
      changedAt: new Date().toISOString(),
      day: day ?? null,
      subject: row.people.find((p) => p.id === data.linkId)?.name ?? null,
    };
    const state = { holder: found(holder), backups, recent: [item, ...row.recent].slice(0, 10) };
    return {
      row: item,
      targetType: "readerDuty",
      fields: ["action", "version"],
      apply: () => history.set(d, state),
    };
  }),
];
