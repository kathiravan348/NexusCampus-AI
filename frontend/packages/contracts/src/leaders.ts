import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";
const event = z.enum(["boarded", "alighted"]);
const candidate = z.strictObject({ id: IdSchema, name: z.string() });
const setup = z.strictObject({
  leaderId: IdSchema.nullable(),
  minimumAge: z.int().min(1).max(99).nullable(),
});
export const LeaderSetupSchema = setup.refine(
  (x) => (x.leaderId === null) === (x.minimumAge === null),
);
export type LeaderSetupInput = z.infer<typeof setup>;
export const LeaderChoices = setup.extend({ id: IdSchema, candidates: z.array(candidate) });
export const LeaderList = z.strictObject({
  id: IdSchema,
  date: IsoDateSchema,
  riders: z.array(candidate.extend({ stop: z.string(), events: z.array(event) })),
});
export const LeaderProposal = z.strictObject({
  tripId: IdSchema,
  riderId: IdSchema,
  event,
  at: UtcDateTimeSchema,
  clientId: z.uuid(),
});
export type LeaderProposalInput = z.infer<typeof LeaderProposal>;
export const LeaderReceipt = z.strictObject({ id: IdSchema });
export const LeaderPending = candidate.extend({ event });
export const LeaderConfirmation = z.strictObject({ deviceId: IdSchema });
