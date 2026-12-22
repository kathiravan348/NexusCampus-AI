/** Stable M76 fixture IDs (D16). */
export const MKT_EXTENSION = {
  timetable: "mex-timetable",
  library: "mex-library",
  withdrawn: "mex-withdrawn",
  theme: "mex-theme",
  language: "mex-language",
} as const;

export const MKT_VERSION = {
  timetable: "mev-timetable-v1",
  timetableUpdate: "mev-timetable-v2",
  library: "mev-library-v1",
  withdrawn: "mev-withdrawn-v1",
  theme: "mev-theme-v1",
  language: "mev-language-v1",
} as const;

export const MKT_REVIEW = {
  timetable: "mer-timetable-v1",
  timetableUpdate: "mer-timetable-v2",
  library: "mer-library-v1",
  withdrawn: "mer-withdrawn-v1",
  theme: "mer-theme-v1",
  language: "mer-language-v1",
} as const;

export const MKT_INSTALL = {
  rvInstalled: "mei-rv-installed",
  rvRequested: "mei-rv-requested",
  ls: "mei-ls-installed",
  nb: "mei-nb-approved",
  ax: "mei-ax-rejected",
  hm: "mei-hm-removed",
} as const;
