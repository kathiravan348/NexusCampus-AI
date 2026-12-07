/** Every M58 (procurement) fixture id as a named constant (D16). */

export const VENDOR = {
  lsCraft: "vnd-ls-craft",
  lsArt: "vnd-ls-art",
  rvPaper: "vnd-rv-paper",
  rvOffice: "vnd-rv-office",
  rvBlocked: "vnd-rv-blocked",
  nbLab: "vnd-nb-lab",
  nbChem: "vnd-nb-chem",
  axStationery: "vnd-ax-stationery",
  axPrint: "vnd-ax-print",
  hmAudio: "vnd-hm-audio",
  hmSound: "vnd-hm-sound",
} as const;

export const PURCHASE_REQUISITION = {
  lsArtSupplies: "pr-ls-art",
  lsExtraBrush: "pr-ls-brush",
  rvAutumnPaper: "pr-rv-autumn",
  rvSouthPaper: "pr-rv-south",
  nbLabSupplies: "pr-nb-lab",
  nbExtraCleaner: "pr-nb-cleaner",
  nbStudioClay: "pr-nb-clay",
  axExamPencils: "pr-ax-exam",
  axMockPacks: "pr-ax-mock",
  axWinterPencils: "pr-ax-winter",
  hmStageCables: "pr-hm-stage",
  hmStudioCables: "pr-hm-studio",
  hmRecitalCables: "pr-hm-recital",
} as const;

export const VENDOR_QUOTE = {
  lsCraft: "vqt-ls-craft",
  lsArt: "vqt-ls-art",
  rvPaper: "vqt-rv-paper",
  rvOffice: "vqt-rv-office",
  rvPaperSouth: "vqt-rv-paper-south",
  rvOfficeSouth: "vqt-rv-office-south",
  nbLab: "vqt-nb-lab",
  nbChem: "vqt-nb-chem",
  nbLabClay: "vqt-nb-lab-clay",
  nbChemClay: "vqt-nb-chem-clay",
  axStationery: "vqt-ax-stationery",
  axPrint: "vqt-ax-print",
  axStationeryWinter: "vqt-ax-stationery-winter",
  axPrintWinter: "vqt-ax-print-winter",
  hmAudio: "vqt-hm-audio",
  hmSound: "vqt-hm-sound",
  hmAudioStudio: "vqt-hm-audio-studio",
  hmSoundStudio: "vqt-hm-sound-studio",
  hmAudioRecital: "vqt-hm-audio-recital",
  hmSoundRecital: "vqt-hm-sound-recital",
} as const;

export const QUOTE_COMPARISON = {
  lsArtSupplies: "pqc-ls-art",
  rvAutumnPaper: "pqc-rv-autumn",
  rvSouthPaper: "pqc-rv-south",
  nbLabSupplies: "pqc-nb-lab",
  nbStudioClay: "pqc-nb-clay",
  axExamPencils: "pqc-ax-exam",
  axWinterPencils: "pqc-ax-winter",
  hmStageCables: "pqc-hm-stage",
  hmStudioCables: "pqc-hm-studio",
  hmRecitalCables: "pqc-hm-recital",
} as const;

export const PURCHASE_ORDER = {
  lsArtSupplies: "po-ls-art",
  rvAutumnPaper: "po-rv-autumn",
  nbLabSupplies: "po-nb-lab",
  axExamPencils: "po-ax-exam",
  axWinterPencils: "po-ax-winter",
  hmStageCables: "po-hm-stage",
  hmStudioCables: "po-hm-studio",
  hmRecitalCables: "po-hm-recital",
} as const;

export const GOODS_RECEIPT = {
  lsArtSupplies: "grn-ls-art",
  rvAutumnPaper: "grn-rv-autumn",
  nbLabSupplies: "grn-nb-lab",
  axExamPencils: "grn-ax-exam",
  hmStageCables: "grn-hm-stage",
} as const;

export const VENDOR_INVOICE = {
  lsArtPaid: "vin-ls-art-paid",
  rvPaperMismatch: "vin-rv-paper-mismatch",
  nbLabPriceMismatch: "vin-nb-lab-mismatch",
  nbLabRejected: "vin-nb-lab-rejected",
  axExamApproved: "vin-ax-exam-approved",
  axWinterReceived: "vin-ax-winter-received",
  hmCableMatched: "vin-hm-cable-matched",
} as const;

/** Opaque D126 file IDs for procurement attachments (quotes, delivery notes, invoices). */
export const PROCURE_FILE = {
  quoteLsCraft: "file-proc-q-ls-craft",
  quoteRvOffice: "file-proc-q-rv-office",
  quoteNbLab: "file-proc-q-nb-lab",
  quoteAxStationery: "file-proc-q-ax-stationery",
  quoteHmAudio: "file-proc-q-hm-audio",
  deliveryLsArt: "file-proc-dn-ls-art",
  deliveryRvAutumn: "file-proc-dn-rv-autumn",
  deliveryNbLab: "file-proc-dn-nb-lab",
  deliveryAxExam: "file-proc-dn-ax-exam",
  deliveryHmStage: "file-proc-dn-hm-stage",
  invoiceLsArtPaid: "file-proc-inv-ls-art-paid",
  invoiceRvPaperMismatch: "file-proc-inv-rv-paper-mismatch",
  invoiceNbLabPriceMismatch: "file-proc-inv-nb-lab-mismatch",
  invoiceNbLabRejected: "file-proc-inv-nb-lab-rejected",
  invoiceAxExamApproved: "file-proc-inv-ax-exam-approved",
  invoiceAxWinterReceived: "file-proc-inv-ax-winter-received",
  invoiceHmCableMatched: "file-proc-inv-hm-cable-matched",
} as const;
