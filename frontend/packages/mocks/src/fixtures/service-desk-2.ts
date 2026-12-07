import type { ServiceDeskAiSuggestion, ServiceRequestEvent } from "@nexus/contracts";
import { PERSON as PER, TENANT } from "./ids";
import {
  SERVICE_CATALOGUE_ITEM as CAT,
  SERVICE_DESK_AI_SUGGESTION as AI,
  SERVICE_REQUEST as REQ,
  SERVICE_REQUEST_EVENT as EV,
} from "./ids-stage5-service";
import { ROLE_PROFILES } from "./role-profiles";

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

type EventKind = ServiceRequestEvent["kind"];
type Visibility = ServiceRequestEvent["visibility"];
type Status = NonNullable<ServiceRequestEvent["fromStatus"]>;
type SuggestionKind = ServiceDeskAiSuggestion["kind"];
type Priority = NonNullable<ServiceDeskAiSuggestion["suggestedPriority"]>;
type Decision = ServiceDeskAiSuggestion["decision"];

function staffId(tenantId: string, personId: string): string {
  const row = ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  );
  if (!row) throw new Error(`Missing staff role profile for ${personId}`);
  return row.id;
}

const lsPriya = staffId(LS, PER.lsPriya);
const rvHelen = staffId(RV, PER.rvHelen);
const nbElena = staffId(NB, PER.nbElena);
const hmDaniel = staffId(HM, PER.hmDaniel);

const ev = (
  id: string,
  target: readonly [string, string],
  meta: readonly [EventKind, Visibility, string | null, string],
  text: string | null,
  transition: readonly [Status | null, Status | null] = [null, null],
): ServiceRequestEvent => ({
  id,
  tenantId: target[0],
  serviceRequestId: target[1],
  kind: meta[0],
  visibility: meta[1],
  text,
  fromStatus: transition[0],
  toStatus: transition[1],
  actorPersonId: meta[2],
  createdAt: meta[3],
});

/** Append-only M63 request events across all 5 demo tenants (no grievance body or named person). */
export const SERVICE_REQUEST_EVENTS: readonly ServiceRequestEvent[] = [
  ev(
    EV.lsDietaryComment,
    [LS, REQ.lsDietary],
    ["comment", "requester", PER.lsPriya, "2026-09-07T06:00:00Z"],
    "Shared the weekly vegetarian menu schedule with the nursery desk.",
  ),
  ev(
    EV.lsDietaryResolved,
    [LS, REQ.lsDietary],
    ["status_change", "requester", PER.lsPriya, "2026-09-07T10:30:00Z"],
    "Menu schedule confirmed.",
    ["open", "resolved"],
  ),
  ev(
    EV.lsReceiptResolved,
    [LS, REQ.lsReceipt],
    ["status_change", "requester", PER.lsPriya, "2026-09-03T06:00:00Z"],
    "Duplicate receipt prepared for collection.",
    ["open", "resolved"],
  ),
  ev(
    EV.lsReceiptClosed,
    [LS, REQ.lsReceipt],
    ["status_change", "requester", PER.lsDeepak, "2026-09-03T11:00:00Z"],
    "Receipt collected, closing request.",
    ["resolved", "closed"],
  ),
  ev(
    EV.rvTabletAssign,
    [RV, REQ.rvTablet],
    ["assignment", "internal", PER.rvHelen, "2026-09-10T09:30:00Z"],
    "Assigned to South campus IT coordinator.",
  ),
  ev(
    EV.rvTabletStart,
    [RV, REQ.rvTablet],
    ["status_change", "requester", PER.rvAmira, "2026-09-10T10:30:00Z"],
    "Investigating device enrolment token.",
    ["open", "in_progress"],
  ),
  ev(
    EV.rvTabletEscalate,
    [RV, REQ.rvTablet],
    ["escalation", "internal", null, "2026-09-11T11:00:00Z"],
    "SLA resolution window exceeded; escalated to school admin queue.",
  ),
  ev(
    EV.rvGrievanceRoute,
    [RV, REQ.rvGrievance],
    ["assignment", "internal", null, "2026-09-12T10:05:00Z"],
    "Routed automatically to an independent leadership handler.",
  ),
  ev(
    EV.rvGrievanceStart,
    [RV, REQ.rvGrievance],
    ["status_change", "internal", PER.rvHelen, "2026-09-12T11:30:00Z"],
    "Confidential review started.",
    ["open", "in_progress"],
  ),
  ev(
    EV.nbTranscriptStart,
    [NB, REQ.nbTranscript],
    ["status_change", "internal", PER.nbElena, "2026-09-09T16:30:00Z"],
    "Checking current semester credit ledger.",
    ["open", "in_progress"],
  ),
  ev(
    EV.nbTranscriptWait,
    [NB, REQ.nbTranscript],
    ["status_change", "requester", PER.nbElena, "2026-09-10T15:00:00Z"],
    "Waiting for confirmation of which semesters to include.",
    ["in_progress", "waiting"],
  ),
  ev(
    EV.axBrochureWithdrawn,
    [AX, REQ.axBrochure],
    ["status_change", "requester", PER.axLakshmi, "2026-09-08T07:30:00Z"],
    "Request withdrawn by requester.",
    ["open", "withdrawn"],
  ),
  ev(
    EV.hmPianoResolved,
    [HM, REQ.hmPiano],
    ["status_change", "requester", PER.hmDaniel, "2026-09-04T09:00:00Z"],
    "Studio B upright piano tuned and checked.",
    ["open", "resolved"],
  ),
  ev(
    EV.hmScheduleComment,
    [HM, REQ.hmScheduleComplaint],
    ["comment", "requester", PER.hmWeiLing, "2026-09-06T04:30:00Z"],
    "Updated room change reminder lead time to 24 hours.",
  ),
  ev(
    EV.hmScheduleResolved,
    [HM, REQ.hmScheduleComplaint],
    ["status_change", "requester", PER.hmWeiLing, "2026-09-06T10:00:00Z"],
    "Schedule notification procedure updated.",
    ["open", "resolved"],
  ),
];

interface SuggestionPayload {
  suggestedCatalogueItemId?: string | null;
  suggestedPriority?: Priority | null;
  draftText?: string | null;
  reasons: readonly string[];
  decidedByStaffProfileId?: string | null;
  decidedAt?: string | null;
}

const suggest = (
  id: string,
  target: readonly [string, string, SuggestionKind, Decision, string],
  payload: SuggestionPayload,
): ServiceDeskAiSuggestion => ({
  id,
  tenantId: target[0],
  serviceRequestId: target[1],
  kind: target[2],
  aiGenerated: true,
  suggestedCatalogueItemId: payload.suggestedCatalogueItemId ?? null,
  suggestedPriority: payload.suggestedPriority ?? null,
  draftText: payload.draftText ?? null,
  reasons: [...payload.reasons],
  createdAt: target[4],
  decision: target[3],
  decidedByStaffProfileId: payload.decidedByStaffProfileId ?? null,
  decidedAt: payload.decidedAt ?? null,
});

/** M63 AI triage and draft suggestions (requests and complaints only — never grievances, D140). */
export const SERVICE_DESK_AI_SUGGESTIONS: readonly ServiceDeskAiSuggestion[] = [
  suggest(
    AI.lsDietaryDraft,
    [LS, REQ.lsDietary, "answer_draft", "accepted", "2026-09-07T04:45:00Z"],
    {
      draftText:
        "The weekly vegetarian snack rotation is posted on the nursery notice board and follows the standard term nutrition menu.",
      reasons: [
        "Matched nursery snack menu guidance in the published parent handbook.",
        "Draft uses neutral operational wording without personal records.",
      ],
      decidedByStaffProfileId: lsPriya,
      decidedAt: "2026-09-07T05:50:00Z",
    },
  ),
  suggest(AI.rvTabletTriage, [RV, REQ.rvTablet, "triage", "accepted", "2026-09-10T09:05:00Z"], {
    suggestedCatalogueItemId: CAT.rvIt,
    suggestedPriority: "high",
    reasons: [
      "Subject references shared device enrolment and sign-in access.",
      "Multi-user library tablet issue matches high-priority IT triage criteria.",
    ],
    decidedByStaffProfileId: rvHelen,
    decidedAt: "2026-09-10T09:25:00Z",
  }),
  suggest(
    AI.nbTranscriptDraft,
    [NB, REQ.nbTranscript, "answer_draft", "edited", "2026-09-09T14:15:00Z"],
    {
      draftText:
        "Unofficial credit summaries are issued within three working days once the requested term range is confirmed.",
      reasons: [
        "Matched registrar turnaround guidance for unofficial transcript requests.",
        "Prompt asks the requester to confirm the term range before issue.",
      ],
      decidedByStaffProfileId: nbElena,
      decidedAt: "2026-09-10T14:50:00Z",
    },
  ),
  suggest(AI.nbLabNoiseTriage, [NB, REQ.nbLabNoise, "triage", "pending", "2026-09-14T18:10:00Z"], {
    suggestedPriority: "high",
    reasons: [
      "Complaint reports recurring evening study-hall disruption.",
      "Suggested high priority for same-week facilities scheduling review.",
    ],
  }),
  suggest(AI.axBatchTriage, [AX, REQ.axBatch, "triage", "pending", "2026-09-11T05:35:00Z"], {
    suggestedCatalogueItemId: CAT.axAcademic,
    suggestedPriority: "normal",
    reasons: [
      "Workbook request matches the batch study material catalogue item.",
      "Standard fulfilment priority applies when no test deadline is flagged.",
    ],
  }),
  suggest(AI.hmPianoDraft, [HM, REQ.hmPiano, "answer_draft", "rejected", "2026-09-04T02:15:00Z"], {
    draftText:
      "Practice room instruments are tuned at the end of each quarter unless an urgent booking clash is logged.",
    reasons: [
      "Matched general quarterly instrument maintenance note.",
      "Suggested routine tuning schedule rather than an immediate studio check.",
    ],
    decidedByStaffProfileId: hmDaniel,
    decidedAt: "2026-09-04T03:20:00Z",
  }),
];
