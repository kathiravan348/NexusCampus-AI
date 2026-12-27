import { z } from "zod";
import { IdSchema } from "./common";
import { LearnerStatusSchema } from "./learners";
import { PageQuerySchema } from "./page";
import { RoleProfileKindSchema } from "./person";
import { UserStatusSchema } from "./user";

/** Most ids one request may ask for. */
export const LIST_IDS_MAX = 100;

const IdsSchema = z.array(IdSchema).min(1).max(LIST_IDS_MAX);

/** Typed words. They are names, so they travel in a body and never in an address (NEX-890). */
export const SearchTextSchema = z.string().trim().min(1).max(100);

/** `-` in front turns the order round. `name` is the preferred name where there is one. */
export const LearnerSortSchema = z.enum([
  "name",
  "-name",
  "number",
  "-number",
  "admitted",
  "-admitted",
]);
export type LearnerSort = z.infer<typeof LearnerSortSchema>;

/** Filters of `GET /learners`; `classGroupId` finds the learners who are in that class now. */
export const LearnerFilterSchema = z.strictObject({
  status: LearnerStatusSchema.optional(),
  institutionId: IdSchema.optional(),
  classGroupId: IdSchema.optional(),
  ids: IdsSchema.optional(),
  personIds: IdsSchema.optional(),
  roleProfileIds: IdsSchema.optional(),
  sort: LearnerSortSchema.optional(),
});
export type LearnerFilter = z.infer<typeof LearnerFilterSchema>;

export const PersonSortSchema = z.enum(["name", "-name"]);
export type PersonSort = z.infer<typeof PersonSortSchema>;

/** Filters of `GET /people`; `kind` finds people with an active profile of that kind. */
export const PersonFilterSchema = z.strictObject({
  kind: RoleProfileKindSchema.optional(),
  ids: IdsSchema.optional(),
  sort: PersonSortSchema.optional(),
});
export type PersonFilter = z.infer<typeof PersonFilterSchema>;

/** Body of `POST /learners/search`: every word must occur in the name or the number. */
export const LearnerSearchSchema = z.strictObject({
  ...LearnerFilterSchema.shape,
  ...PageQuerySchema.shape,
  search: SearchTextSchema,
});
export type LearnerSearch = z.input<typeof LearnerSearchSchema>;

/** Body of `POST /people/search`: every word must occur in the name. */
export const PersonSearchSchema = z.strictObject({
  ...PersonFilterSchema.shape,
  ...PageQuerySchema.shape,
  search: SearchTextSchema,
});
export type PersonSearch = z.input<typeof PersonSearchSchema>;

/** `lastSignIn` puts those who never signed in last. */
export const UserSortSchema = z.enum(["name", "-name", "lastSignIn", "-lastSignIn"]);
export type UserSort = z.infer<typeof UserSortSchema>;

/** Filters of `GET /users`. */
export const UserFilterSchema = z.strictObject({
  status: UserStatusSchema.optional(),
  ids: IdsSchema.optional(),
  sort: UserSortSchema.optional(),
});
export type UserFilter = z.infer<typeof UserFilterSchema>;

/** Body of `POST /users/search`: every word must occur in the name or the email. */
export const UserSearchSchema = z.strictObject({
  ...UserFilterSchema.shape,
  ...PageQuerySchema.shape,
  search: SearchTextSchema,
});
export type UserSearch = z.input<typeof UserSearchSchema>;

/** Body of `POST /households/search`: every word must occur in the family's name or in that of one member. */
export const HouseholdSearchSchema = z.strictObject({
  ...PageQuerySchema.shape,
  search: SearchTextSchema,
});
export type HouseholdSearch = z.input<typeof HouseholdSearchSchema>;

export const StaffNameFilterSchema = z.strictObject({ ids: IdsSchema });

/** `GET /staff-names?ids=`: what staff may know of a colleague whose profile stands on a record (D362). */
export const StaffNameSchema = z.strictObject({
  staffProfileId: IdSchema,
  name: z.string().min(1),
});
export type StaffName = z.infer<typeof StaffNameSchema>;
