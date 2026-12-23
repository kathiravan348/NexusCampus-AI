import {
  EdgeCodeIssuedSchema,
  EdgeEnrolmentSchema,
  EdgeNodeSchema,
  EdgeSyncConflictSchema,
  type EdgeConflictResolveInput,
  type EdgeEnrolmentDecision,
  type EdgeNodeInput,
  type EdgeRetireInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M79 campus server, joining request and conflict changes (NEX-770, D276): online only. */
interface Change<T> {
  readonly id: string;
  readonly input: T;
}
const nodes = (s: KeyScope) => queryKeys.m79.nodes(s, null).slice(0, -1);
const enrolments = (s: KeyScope) => queryKeys.m79.enrolments(s, null).slice(0, -1);
const conflicts = (s: KeyScope) => queryKeys.m79.conflicts(s, null).slice(0, -1);
const node = (id: string, step = "") => `/edge-nodes/${encodeURIComponent(id)}${step}`;

/** Answers with the joining code once; call `reset()` after reading it so that it does not stay in memory. */
export const useAddEdgeNode = () =>
  useOnlineWrite(
    "POST",
    (body: EdgeNodeInput) => ({ path: "/edge-nodes", body }),
    EdgeCodeIssuedSchema,
    [nodes, enrolments],
  );

/** Like `useAddEdgeNode`: the code is in this one answer. */
export const useNewEdgeCode = () =>
  useOnlineWrite("POST", (id: string) => ({ path: node(id, "/code") }), EdgeCodeIssuedSchema, [
    enrolments,
  ]);

export const useRenameEdgeNode = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<EdgeNodeInput>) => ({ path: node(id), body: input }),
    EdgeNodeSchema,
    [nodes],
  );

export const useRetireEdgeNode = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<EdgeRetireInput>) => ({ path: node(id, "/retire"), body: input }),
    EdgeNodeSchema,
    [nodes],
  );

/** Only for a server that never joined. */
export const useRemoveEdgeNode = () =>
  useOnlineWrite("DELETE", (id: string) => ({ path: node(id) }), EdgeNodeSchema, [
    nodes,
    enrolments,
  ]);

export const useDecideEdgeEnrolment = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<EdgeEnrolmentDecision>) => ({
      path: `/edge-enrolments/${encodeURIComponent(id)}/decision`,
      body: input,
    }),
    EdgeEnrolmentSchema,
    [enrolments, nodes],
  );

export const useResolveEdgeConflict = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<EdgeConflictResolveInput>) => ({
      path: `/edge-sync-conflicts/${encodeURIComponent(id)}/resolve`,
      body: input,
    }),
    EdgeSyncConflictSchema,
    [conflicts],
  );
