/** Every M47 (HR & recruitment) fixture id as a named constant (D16). */

export const POSITION = {
  lsDirector: "pos-ls-director",
  lsEducator: "pos-ls-educator",
  rvPrincipal: "pos-rv-principal",
  rvTeacher: "pos-rv-teacher",
  rvLabTech: "pos-rv-lab-tech",
  nbDean: "pos-nb-dean",
  nbLecturer: "pos-nb-lecturer",
  nbVisiting: "pos-nb-visiting",
  axDirector: "pos-ax-director",
  axFaculty: "pos-ax-faculty",
  hmPrincipal: "pos-hm-principal",
  hmInstructor: "pos-hm-instructor",
} as const;

export const STAFF_EMPLOYMENT = {
  lsPriya: "emp-ls-priya",
  lsArjun: "emp-ls-arjun",
  rvHelen: "emp-rv-helen",
  rvTom: "emp-rv-tom",
  rvAmira: "emp-rv-amira",
  nbRobert: "emp-nb-robert",
  nbElena: "emp-nb-elena",
  nbMarcus: "emp-nb-marcus",
  axKarthik: "emp-ax-karthik",
  axMeena: "emp-ax-meena",
  axSuresh: "emp-ax-suresh",
  hmWeiLing: "emp-hm-weiling",
  hmDaniel: "emp-hm-daniel",
  hmPriya: "emp-hm-priya",
} as const;

export const ONBOARDING_TASK = {
  lsDocument: "obt-ls-document",
  lsAccount: "obt-ls-account",
  lsTraining: "obt-ls-training",
  lsEquipment: "obt-ls-equipment",
  lsInduction: "obt-ls-induction",
  lsOther: "obt-ls-other",
} as const;

export const JOB_POST = {
  rvTeacher: "jbp-rv-teacher",
  rvLabTech: "jbp-rv-lab-tech",
  nbLecturer: "jbp-nb-lecturer",
  nbVisiting: "jbp-nb-visiting",
} as const;

export const JOB_CHANNEL_EXTERNAL = {
  rvTeacher: "demo-rv-tch-01",
  nbLecturer: "demo-nb-lec-01",
  nbVisiting: "demo-nb-vis-01",
} as const;

export const APPLICANT = {
  rvClaire: "app-rv-claire",
  rvSamir: "app-rv-samir",
  rvHannah: "app-rv-hannah",
  rvDavid: "app-rv-david",
  nbMaya: "app-nb-maya",
  nbOwen: "app-nb-owen",
  nbNadia: "app-nb-nadia",
  nbLucas: "app-nb-lucas",
} as const;

export const CV_SCREENING_SUGGESTION = {
  rvSamir: "cvs-rv-samir",
  rvHannah: "cvs-rv-hannah",
  nbLucas: "cvs-nb-lucas",
  nbMaya: "cvs-nb-maya",
} as const;

export const INTERVIEW = {
  rvHannahScheduled: "int-rv-hannah-scheduled",
  rvDavidDone: "int-rv-david-done",
  nbMayaDone: "int-nb-maya-done",
  nbOwenNoShow: "int-nb-owen-no-show",
  nbNadiaCancelled: "int-nb-nadia-cancelled",
} as const;

export const OFFER = {
  rvHannahDraft: "ofr-rv-hannah-draft",
  rvDavidWithdrawn: "ofr-rv-david-withdrawn",
  rvDavidSent: "ofr-rv-david-sent",
  nbMayaAccepted: "ofr-nb-maya-accepted",
  nbNadiaDeclined: "ofr-nb-nadia-declined",
} as const;
