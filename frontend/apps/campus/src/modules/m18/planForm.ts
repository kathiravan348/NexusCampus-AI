import type { FeePlan, Institution } from "@nexus/contracts";
import { basisPointsToPercent, minorToMajor, percentToBasisPoints } from "./feeForm";
import { majorToMinor } from "./PaymentsTab";

/** A fee plan as its form holds it: amounts and shares are the typed text. */
export interface PlanDraft {
  institutionId: string;
  academicYearId: string;
  programId: string;
  yearLevelId: string;
  name: string;
  currency: string;
  lines: { feeHeadId: string; amount: string }[];
  instalments: { code: string; dueOn: string; share: string }[];
}

export function planDraft(plan: FeePlan | null, institution: Institution | undefined): PlanDraft {
  return {
    institutionId: plan?.institutionId ?? institution?.id ?? "",
    academicYearId: plan?.academicYearId ?? "",
    programId: plan?.programId ?? "",
    yearLevelId: plan?.yearLevelId ?? "",
    name: plan?.name ?? "",
    currency: plan?.currency ?? institution?.locale.currency ?? "",
    lines: plan?.lines.map((line) => ({
      feeHeadId: line.feeHeadId,
      amount: minorToMajor(line.amount, plan.currency),
    })) ?? [{ feeHeadId: "", amount: "" }],
    instalments: plan?.instalments.map((item) => ({
      code: item.code,
      dueOn: item.dueOn,
      share: basisPointsToPercent(item.sharePercentBasisPoints),
    })) ?? [{ code: "INST1", dueOn: "", share: "100" }],
  };
}

/** The request of a draft; text that is no number becomes NaN, which the contract refuses. */
export function planInput(draft: PlanDraft) {
  const currency = draft.currency.trim().toUpperCase();
  return {
    institutionId: draft.institutionId,
    academicYearId: draft.academicYearId,
    programId: draft.programId || null,
    yearLevelId: draft.yearLevelId || null,
    name: draft.name,
    currency,
    lines: draft.lines.map((line) => ({
      feeHeadId: line.feeHeadId,
      amount: majorToMinor(line.amount, currency),
    })),
    instalments: draft.instalments.map((item) => ({
      code: item.code,
      dueOn: item.dueOn,
      sharePercentBasisPoints: percentToBasisPoints(item.share),
    })),
  };
}
