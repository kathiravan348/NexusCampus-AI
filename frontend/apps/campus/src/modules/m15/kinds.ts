import type { ProgramKind, SubjectKind } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";

export const PROGRAM_KIND_KEY: Readonly<Record<ProgramKind, MessageKey>> = {
  early_years: "m15.programKind.earlyYears",
  school_stage: "m15.programKind.schoolStage",
  degree: "m15.programKind.degree",
  diploma: "m15.programKind.diploma",
  certificate: "m15.programKind.certificate",
  course: "m15.programKind.course",
  batch_program: "m15.programKind.batchProgram",
};

export const SUBJECT_KIND_KEY: Readonly<Record<SubjectKind, MessageKey>> = {
  core: "m15.subjectKind.core",
  elective: "m15.subjectKind.elective",
  language: "m15.subjectKind.language",
  activity: "m15.subjectKind.activity",
  lab: "m15.subjectKind.lab",
  project: "m15.subjectKind.project",
};
