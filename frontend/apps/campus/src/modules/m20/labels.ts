import type { AssessmentKind, AssessmentStatus, GradingSchemeKind } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";

export const KIND_LABELS: Record<AssessmentKind, MessageKey> = {
  test: "m20.kind.test",
  assignment: "m20.kind.assignment",
  project: "m20.kind.project",
  practical: "m20.kind.practical",
  oral: "m20.kind.oral",
  observation: "m20.kind.observation",
};

export const STATUS_LABELS: Record<AssessmentStatus, MessageKey> = {
  draft: "m20.status.draft",
  open: "m20.status.open",
  marking: "m20.status.marking",
  moderated: "m20.status.moderated",
  published: "m20.status.published",
};

export const SCHEME_LABELS: Record<GradingSchemeKind, MessageKey> = {
  percent: "m20.scheme.percent",
  letter: "m20.scheme.letter",
  gpa: "m20.scheme.gpa",
  descriptor: "m20.scheme.descriptor",
  competency: "m20.scheme.competency",
};
