import type { InstitutionType, ProgramKind, SubjectKind } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";

/** A ready-made row: its code and the text key of its name, with a number where the text has one. */
interface TemplateRow {
  readonly code: string;
  readonly nameKey: MessageKey;
  readonly number?: number;
}
export interface TemplateProgram extends TemplateRow {
  readonly kind: ProgramKind;
  readonly durationYears: number | null;
  readonly levels: readonly TemplateRow[];
}
export interface TemplateSubject extends TemplateRow {
  readonly kind: SubjectKind;
}
export interface StructureTemplate {
  readonly programs: readonly TemplateProgram[];
  readonly subjects: readonly TemplateSubject[];
}

const row = (code: string, name: string, number?: number): TemplateRow => ({
  code,
  nameKey: `m15.starter.${name}` as MessageKey,
  ...(number === undefined ? {} : { number }),
});
const program = (
  code: string,
  name: string,
  kind: ProgramKind,
  durationYears: number | null,
  levels: readonly TemplateRow[],
): TemplateProgram => ({ ...row(code, name), kind, durationYears, levels });
const subject = (code: string, name: string, kind: SubjectKind): TemplateSubject => ({
  ...row(code, name),
  kind,
});
const numbered = (prefix: string, name: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => row(`${prefix}${from + i}`, name, from + i));

const EARLY_YEARS = program("EY", "earlyYears", "early_years", 3, [
  row("NUR", "nursery"),
  row("LKG", "lowerKindergarten"),
  row("UKG", "upperKindergarten"),
]);
const STEPS = [row("BEG", "beginner"), row("INT", "intermediate"), row("ADV", "advanced")] as const;
const ENGLISH = subject("ENG", "english", "language");
const MATHEMATICS = subject("MATH", "mathematics", "core");
const COMPUTER_SCIENCE = subject("CS", "computerScience", "core");
const ART = subject("ART", "art", "activity");
const PROJECT = subject("PROJ", "project", "project");
const THEORY = subject("THEO", "theory", "core");
const PRACTICAL = subject("PRAC", "practical", "lab");
const SCIENCES = [
  subject("PHY", "physics", "core"),
  subject("CHEM", "chemistry", "core"),
  subject("BIO", "biology", "core"),
] as const;

/** Starter structures by institution type (NEX-789). A group has none: its institutions have their own. */
export const STRUCTURE_TEMPLATES: Readonly<Record<InstitutionType, StructureTemplate | null>> = {
  ey: {
    programs: [EARLY_YEARS],
    subjects: [
      subject("LANG", "languageLiteracy", "language"),
      subject("NUM", "numbers", "core"),
      ART,
      subject("MUS", "music", "activity"),
      subject("PLAY", "outdoorPlay", "activity"),
    ],
  },
  k12: {
    programs: [
      EARLY_YEARS,
      program("PRI", "primary", "school_stage", 5, numbered("G", "grade", 1, 5)),
      program("MID", "middle", "school_stage", 3, numbered("G", "grade", 6, 8)),
      program("SEC", "secondary", "school_stage", 2, numbered("G", "grade", 9, 10)),
      program("SRS", "seniorSecondary", "school_stage", 2, numbered("G", "grade", 11, 12)),
    ],
    subjects: [
      ENGLISH,
      subject("LANG2", "secondLanguage", "language"),
      MATHEMATICS,
      subject("SCI", "science", "core"),
      subject("SOC", "socialStudies", "core"),
      COMPUTER_SCIENCE,
      ART,
      subject("PE", "physicalEducation", "activity"),
      ...SCIENCES,
      subject("ACC", "accountancy", "elective"),
      subject("ECO", "economics", "elective"),
    ],
  },
  he: {
    programs: [
      program("UG", "bachelor", "degree", 3, numbered("S", "semester", 1, 6)),
      program("PG", "master", "degree", 2, numbered("S", "semester", 1, 4)),
    ],
    subjects: [
      ENGLISH,
      MATHEMATICS,
      COMPUTER_SCIENCE,
      subject("ELEC", "openElective", "elective"),
      PROJECT,
    ],
  },
  voc: {
    programs: [
      program("CERT", "certificate", "certificate", 1, numbered("S", "semester", 1, 2)),
      program("DIP", "diploma", "diploma", 2, numbered("S", "semester", 1, 4)),
    ],
    subjects: [
      THEORY,
      PRACTICAL,
      subject("WORK", "workplaceSkills", "core"),
      subject("PLACE", "workPlacement", "project"),
    ],
  },
  tp: {
    programs: [
      program("PREP", "examPreparation", "batch_program", null, [
        row("FND", "foundation"),
        row("ADV", "advanced"),
        row("REV", "revision"),
      ]),
    ],
    subjects: [MATHEMATICS, ...SCIENCES, subject("TEST", "practiceTests", "activity")],
  },
  sk: {
    programs: [program("SKILL", "skillsCourse", "course", null, STEPS)],
    subjects: [THEORY, PRACTICAL, PROJECT],
  },
  onl: {
    programs: [program("ONL", "onlineCourse", "course", null, STEPS)],
    subjects: [THEORY, PROJECT, subject("TEST", "practiceTests", "activity")],
  },
  grp: null,
};
