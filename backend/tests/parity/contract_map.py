"""Frozen contract name (`frontend/packages/contracts`, D43) → the backend model that serves it (NEX-059)."""

from pydantic import BaseModel, RootModel

from nexus.core.errors import ApiErrorEnvelope
from nexus.core.events import DomainEvent
from nexus.modules.m01.schemas import CalendarOut, CampusOut, GroupOut, InstitutionOut, LocaleSettings, TypeProfileOut
from nexus.modules.m02.schemas import (
    InvitedUserOut,
    PermissionOut,
    PersonOut,
    RoleAssignmentOut,
    RoleOut,
    RoleProfileOut,
    SessionOut,
    UserOut,
)
from nexus.modules.m02.sso import SsoProviderOut
from nexus.modules.m03.schemas import FontOut, ThemeOut
from nexus.modules.m04.schemas import RevisionOut, TextOverrideOut
from nexus.modules.m05.router import EntitlementOut, PlanOut
from nexus.modules.m05.usage import UsageMeterOut
from nexus.modules.m06.packs import CompliancePackOut
from nexus.modules.m06.schemas import AuditEventOut, ConsentOut, DataSubjectRequestOut
from nexus.modules.m07.schemas import DeliveryOut, PreferenceOut, TemplateOut
from nexus.modules.m08.schemas import CustomFieldOut, FormOut, NumberingOut, WorkflowOut
from nexus.modules.m09.schemas import ColumnMappingOut, ImportComparisonOut, ImportJobOut, ImportRowIssueOut
from nexus.modules.m10.service import ConflictOut, DeviceOut
from nexus.modules.m11.schemas import AiCreditOut, AiSettingsOut, AssistAnswerOut
from nexus.modules.m12.schemas import (
    AdmissionOfferOut,
    ApplicationOut,
    EnquiryFormSummaryOut,
    EnquiryOut,
    PublicEnquiryFormOut,
    WaitlistEntryOut,
)
from nexus.modules.m13.schemas import EnrolmentOut, LearnerDocumentOut, LearnerOut
from nexus.modules.m14.schemas import AuthorisedPickupOut, GuardianRelationshipOut, HouseholdOut
from nexus.modules.m15.schemas import ClassGroupOut, ProgramOut, SubjectOfferingOut, SubjectOut, YearLevelOut
from nexus.modules.m16.schemas import BellScheduleOut, RoomOut, TeacherLoadOut, TimetableSlotOut
from nexus.modules.m17.schemas import (
    AttendanceMarkOut,
    AttendanceSessionOut,
    LeaveRequestOut,
    PaperOut,
    RosterEntryOut,
)
from nexus.modules.m18.schemas import (
    ConcessionOut,
    FeeHeadOut,
    FeeInvoiceOut,
    FeePaymentOut,
    FeePlanOut,
    FeeRefundOut,
    InvoiceRunOut,
    ReceiptOut,
)
from nexus.modules.m19.schemas import (
    BudgetOut,
    FinancialYearClosingOut,
    FinancialYearOut,
    JournalEntryOut,
    LedgerAccountOut,
)
from nexus.modules.m20.schemas import AssessmentOut, GradingSchemeOut, MarkEntryOut, RubricOut, WeightsOut
from nexus.modules.m20.schemas import PaperOut as GradebookPaperOut
from nexus.modules.m21.schemas import (
    ExamCheckOut,
    ExamOut,
    ExamPaperOut,
    ExamPrintOut,
    HallTicketOut,
    RevaluationRequestOut,
    SeatAssignmentOut,
)
from nexus.modules.m22.document_schemas import DocumentPrintOut, IdCardPrintOut
from nexus.modules.m22.schemas import (
    IssuedDocumentOut,
    IssuedDocumentReadOut,
    ReportCardCheckOut,
    ReportCardOut,
    ReportCardPrintOut,
)
from nexus.modules.m24.schemas import MeetingBookingOut, MeetingSlotOut, MessageThreadOut, NoticeOut, ThreadMessageOut
from nexus.modules.m28.schemas import AttentionOut, FiguresOut, KpiOut, RoleHomeOut
from nexus.modules.m29.schemas import (
    CoverageEntryOut,
    LessonPlanOut,
    OutcomeFrameworkOut,
    OutcomeMappingOut,
    OutcomeOut,
    SyllabusCoverage,
    SyllabusUnitOut,
)
from nexus.modules.m30.schemas import (
    CourseItemOut,
    CourseModuleOut,
    CourseProgressOut,
    CourseSpaceOut,
    DiscussionPostOut,
    DiscussionThreadOut,
)
from nexus.modules.m31.schemas import ContentAssetOut, ContentAttemptOut, ContentItemOut
from nexus.modules.m32.schemas import (
    AiMarkingSuggestionOut,
    AssignmentOut,
    AssignmentSubmissionOut,
    OriginalitySignalOut,
    PeerReviewOut,
    SubmissionFeedbackOut,
)
from nexus.modules.m33.schemas import (
    AttemptDeliveryOut,
    ItemStatisticOut,
    OnlineTestOut,
    QuestionBankOut,
    QuestionDeliveryOut,
    QuestionItemOut,
    TestAttemptOut,
    TestResponseOut,
)
from nexus.modules.m34.schemas import (
    ProctoringFlagOut,
    ProctoringSessionOut,
    ProctoringSettingsOut,
    RecordingSegmentOut,
)
from nexus.modules.m35.schemas import (
    LearningPathOut,
    MasteryRecordOut,
    TutorMessageOut,
    TutorSessionOut,
    TutorSettingsOut,
)
from nexus.modules.m36.schemas import LiveJoinOut, LiveRecordingOut, LiveSessionOut, LiveSummaryOut
from nexus.modules.m37.schemas import (
    DaySummaryOut,
    DiaryEntryOut,
    MilestoneProgressOut,
    ObservationOut,
    PickupCheckOut,
    RatioSnapshotOut,
)
from nexus.modules.m38.schemas import (
    AccommodationOut,
    GoalProgressOut,
    SupportGoalOut,
    SupportPlanOut,
    SupportSessionOut,
)
from nexus.modules.m39.schemas import (
    CatalogueRecordOut,
    HoldOut,
    LibraryCopyOut,
    LibraryFineOut,
    LoanOut,
    ReadingRecommendationOut,
)
from nexus.modules.m40.schemas import (
    DoubtAnswerOut,
    DoubtOut,
    ParentReportOut,
    TestRankOut,
    TestSeriesOut,
    WeakTopicPlanOut,
)
from nexus.modules.m41.schemas import (
    CatalogueCourseOut,
    ClassSessionOut,
    LevelExamOut,
    PackPurchaseOut,
    PracticeFeedbackOut,
    SessionBookingOut,
    SessionPackOut,
)
from nexus.modules.m42.schemas import (
    DegreeAuditOut,
    ElectiveRegistrationOut,
    PathAdviceOut,
    ProgramRequirementOut,
    RegistrationWindowOut,
    ThesisOut,
)
from nexus.modules.m43.schemas import (
    AffiliateConversionOut,
    AffiliateOut,
    CouponOut,
    StoreOrderOut,
    StoreProductOut,
    StoreSubscriptionOut,
)
from nexus.modules.m44.schemas import (
    QuestionResultOut,
    SurveyOut,
    SurveyResponseOut,
    SurveysAnsweredOut,
    ThemeSummaryOut,
)
from nexus.modules.m45.schemas import (
    CredentialTemplateOut,
    CredentialVerificationOut,
    HiddenCredentialsOut,
    IssuedCredentialOut,
)
from nexus.modules.m46.schemas import EngagementSnapshotOut, InterventionOut, RiskScoreOut
from nexus.modules.m47.recruitment_schemas import (
    ApplicantOut,
    CvScreeningSuggestionOut,
    InterviewOut,
    JobPostOut,
    OfferOut,
)
from nexus.modules.m47.schemas import (
    OnboardingTaskOut,
    PositionOut,
    StaffEmploymentOut,
)
from nexus.modules.m48.output_schemas import (
    BankPaymentFileOut,
    PayrollAnomalyFlagOut,
    StatutoryFilingOut,
)
from nexus.modules.m48.schemas import (
    FileLinkOut,
    PayrollRulePackOut,
    PayRunOut,
    PayslipOut,
    SalaryStructureOut,
)
from nexus.modules.m49.schemas import (
    LeaveBalanceOut,
    LeavePolicyOut,
    LeaveTypeOut,
    ShiftAssignmentOut,
    ShiftOut,
    StaffAttendanceDayOut,
    StaffClockEventOut,
    StaffLeaveRequestOut,
)
from nexus.modules.m50.schemas import (
    AppraisalAiSuggestionOut,
    AppraisalCycleOut,
    AppraisalReviewOut,
    PdCourseOut,
    StaffCertificationOut,
    StaffGoalOut,
    StaffObservationOut,
)
from nexus.modules.m51.schemas import (
    CoverAssignmentOut,
    CoverFairnessRuleOut,
    CoverLoadOut,
    CoverProposalOut,
    CoverRequestOut,
)
from nexus.modules.m52.schemas import (
    BoardingScanOut,
    DelayAlertOut,
    DriverAssignmentOut,
    RouteSuggestionOut,
    StopAssignmentOut,
    TransportRouteOut,
    TransportTripOut,
    VehicleOut,
    VehiclePositionOut,
)
from nexus.modules.m53.schemas import (
    AllocationSuggestionOut,
    BedAllocationOut,
    HostelBlockOut,
    HostelRoomOut,
    MessSubscriptionOut,
    OutPassOut,
    RollCallMarkOut,
    RollCallOut,
)
from nexus.modules.m54.schemas import (
    DailyMenuOut,
    DemandForecastOut,
    MealPlanOut,
    MenuItemOut,
    PosSaleOut,
    PosSaleRefundOut,
    PreOrderOut,
)
from nexus.modules.m55.schemas import OrderOut as ShopOrderOut
from nexus.modules.m55.schemas import ProductOut as ShopProductOut
from nexus.modules.m55.schemas import RestockOut as RestockSuggestionOut
from nexus.modules.m55.schemas import SaleOut as ShopSaleOut
from nexus.modules.m55.schemas import VariantOut as ShopVariantOut
from nexus.modules.m56.schemas import (
    AccessTapOut,
    CampusCardOut,
    SpendingLimitOut,
    TopUpOut,
    WalletEntryOut,
    WalletOut,
)
from nexus.modules.m57.audit_schemas import (
    AssetAuditLineOut,
    AssetAuditOut,
    StockCountLineOut,
    StockCountOut,
    StockReorderSuggestionOut,
)
from nexus.modules.m57.schemas import (
    AssetDepreciationOut,
    AssetOut,
    InventoryStoreOut,
    StockItemOut,
    StockLevelOut,
    StockMovementOut,
)
from nexus.modules.m58.schemas import (
    GoodsReceiptOut,
    ProcurementQuoteComparisonOut,
    PurchaseOrderOut,
    PurchaseRequisitionOut,
    PurchaseThreeWayMatchOut,
    VendorInvoiceOut,
    VendorOut,
    VendorQuoteOut,
)
from nexus.modules.m59.schemas import (
    FacilityBookingOut,
    MaintenanceAiTriageOut,
    MaintenancePlanOut,
    MaintenanceTicketOut,
)
from nexus.modules.m60.schemas import (
    GateLogEntryOut,
    GateRestrictionOut,
    VisitorBadgeOut,
    VisitorPassOut,
)
from nexus.modules.m61.schemas import (
    AllergyOut,
    ClinicVisitOut,
    HealthFileOut,
    HealthIncidentOut,
    ImmunisationOut,
    MedicationAdministrationOut,
    MedicationOrderOut,
    UploadOut,
)
from nexus.modules.m62.schemas import CaseOut as SafeguardingCaseOut
from nexus.modules.m62.schemas import ChronologyOut as SafeguardingChronologyEntryOut
from nexus.modules.m62.schemas import IncidentOut as BehaviourIncidentOut
from nexus.modules.m62.schemas import PointOut as BehaviourPointOut
from nexus.modules.m62.schemas import RiskOut as RiskSignalOut
from nexus.modules.m62.schemas import SessionOut as CounsellingSessionOut
from nexus.modules.m62.schemas import SettingOut
from nexus.modules.m63.schemas import (
    ServiceCatalogueItemOut,
    ServiceDeskAiSuggestionOut,
    ServiceRequestEventOut,
    ServiceRequestOut,
)
from nexus.modules.m64.schemas import (
    CampusEventOut,
    ClubMembershipOut,
    ClubOut,
    EventPlanDraftOut,
    EventRegistrationOut,
    HouseOut,
    HousePointOut,
)
from nexus.modules.m65.schemas import (
    FitnessRecordOut,
    MatchContributionOut,
    SportFixtureOut,
    SportTeamOut,
    TrainingAttendanceOut,
    TrainingSessionOut,
)
from nexus.modules.m66.away import DayAway
from nexus.modules.m66.journey_group_schemas import (
    StudentBusListOut,
    StudentMarkReceiptOut,
    TripGroupsViewOut,
)
from nexus.modules.m66.journey_schemas import JourneyExceptionsOut, JourneyViewOut
from nexus.modules.m66.messages import TripMessagesOut
from nexus.modules.m66.movement_schemas import TripMovementsViewOut
from nexus.modules.m66.occasions import TripOccasionPrefillOut, TripOccasionSyncOut
from nexus.modules.m66.readiness import TripReadinessOut
from nexus.modules.m66.schemas import (
    RiskAssessmentOut,
    TripAiDraftOut,
    TripConsentFileOut,
    TripConsentOut,
    TripMedicalSummaryOut,
    TripOut,
    TripPaymentOut,
    TripRefundOut,
    TripRefundRunOut,
    TripRollCallOut,
    TripVersionOut,
)
from nexus.modules.m66.stay_schemas import TripStaysViewOut
from nexus.modules.m66.travel_schemas import HiredDriverContactsOut, TripDriverSheetOut, TripTravelViewOut
from nexus.modules.m67.schemas import ApplicationOut as PlacementApplicationOut
from nexus.modules.m67.schemas import DriveOut as PlacementDriveOut
from nexus.modules.m67.schemas import GuidanceOut as GuidanceSessionOut
from nexus.modules.m67.schemas import JobMatchOut, PlacementFileOut, RecruiterOut, ResumeReviewOut
from nexus.modules.m67.schemas import OfferOut as PlacementOfferOut
from nexus.modules.m68.schemas import (
    EmployerReviewOut,
    InternshipHoursOut,
    InternshipOut,
    LogbookEntryOut,
    LogbookSummaryOut,
)
from nexus.modules.m69.schemas import AgreementOut as ExchangeAgreementOut
from nexus.modules.m69.schemas import ChecklistOut as MobilityChecklistOut
from nexus.modules.m69.schemas import EnrolmentOut as ExchangeEnrolmentOut
from nexus.modules.m69.schemas import FileOut as InternationalFileOut
from nexus.modules.m69.schemas import ProfileOut as InternationalProfileOut
from nexus.modules.m69.schemas import TransferOut as CreditTransferOut
from nexus.modules.m69.schemas import VisaOut as VisaRecordOut
from nexus.modules.m70.outreach_schemas import DraftOut as AppealDraftOut
from nexus.modules.m70.outreach_schemas import SegmentOut as DonorSegmentOut
from nexus.modules.m70.schemas import AlumnusOut, CampaignOut, DonationOut
from nexus.modules.m70.schemas import EventOut as AlumniEventOut
from nexus.modules.m70.schemas import FundOut as EndowmentFundOut
from nexus.modules.m71.schemas import (
    ResearchBudgetLineOut,
    ResearchEthicsApprovalOut,
    ResearchGrantOut,
    ResearchProjectOut,
    ResearchPublicationOut,
)
from nexus.modules.m72.schemas import (
    AccreditationCriterionOut,
    AccreditationEvidenceLinkOut,
    AccreditationFrameworkOut,
    AccreditationSelfStudyReportOut,
)
from nexus.modules.m83.access import AccessGrantOut, AccessRequestOut, BreakGlassNoticeOut
from nexus.modules.m83.keys import KeyStatusOut
from nexus.modules.m84.router import DiagnosticBundle, DiagnosticContent
from nexus.modules.m85.schemas import (
    CrisisLogEntryOut,
    EmergencyAiDraftOut,
    EmergencyBroadcastOut,
    EmergencyEventOut,
    MusterEntryOut,
    ReunificationOut,
)
from nexus.modules.m86.schemas import (
    DecisionsChangedOut,
    PromotionDecisionOut,
    PromotionDecisionReadOut,
    RehearsalOut,
    RolloverClassesOut,
    RolloverRunOut,
    RunListOut,
)
from nexus.modules.m87.schemas import (
    AidApplicationOut,
    AidAwardOut,
    AidDisbursementOut,
    AidEligibilityMatchOut,
    AidMeansTestOut,
    AidProgrammeOut,
    AidRenewalCheckOut,
    AidSponsorOut,
    AidSponsorReportOut,
)
from nexus.modules.m88.schemas import (
    ArchiveRecordOut,
    ArchiveRecordVersionOut,
    StatutoryReturnIssueOut,
    StatutoryReturnPackOut,
    StatutoryReturnRunOut,
)
from nexus.modules.m89.schemas import (
    EquipmentCalibrationOut,
    LabRiskCheckOut,
    LabSafetyLogEntryOut,
    PracticalCompetencyOut,
    PracticalLogEntryOut,
    PracticalProgressOut,
)
from nexus.modules.m90.schemas import (
    GovernanceBodyOut,
    GovernanceMeetingOut,
    GovernanceMinutesAiSummaryOut,
    GovernanceMinutesOut,
    GovernanceResolutionOut,
    PolicyAcknowledgementOut,
    PolicyOut,
    PolicyVersionOut,
)
from nexus.modules.m91.schemas import (
    LearnerMediaConsentOut,
    MediaItemOut,
    PortfolioEntryOut,
    PortfolioExportOut,
    PortfolioOut,
)
from tests.parity.stage7_contract_map import STAGE7_MODELS


class _TutorMessageModel(RootModel[TutorMessageOut]):
    pass


CONTRACT_MODELS: dict[str, type[BaseModel]] = {
    "ApiError": ApiErrorEnvelope,
    "DomainEvent": DomainEvent,
    "LocaleSettings": LocaleSettings,
    "Group": GroupOut,
    "Institution": InstitutionOut,
    "Campus": CampusOut,
    "InstitutionTypeProfile": TypeProfileOut,
    "AcademicCalendar": CalendarOut,
    "Person": PersonOut,
    "RoleProfile": RoleProfileOut,
    "User": UserOut,
    "InvitedUser": InvitedUserOut,
    "Session": SessionOut,
    "SsoProvider": SsoProviderOut,
    "Permission": PermissionOut,
    "Role": RoleOut,
    "RoleAssignment": RoleAssignmentOut,
    "Theme": ThemeOut,
    "Font": FontOut,
    "TextOverride": TextOverrideOut,
    "TextOverrideRevision": RevisionOut,
    "Plan": PlanOut,
    "Entitlement": EntitlementOut,
    "UsageMeter": UsageMeterOut,
    "AuditEvent": AuditEventOut,
    "Consent": ConsentOut,
    "DataSubjectRequest": DataSubjectRequestOut,
    "CompliancePack": CompliancePackOut,
    "NotificationTemplate": TemplateOut,
    "NotificationDelivery": DeliveryOut,
    "NotificationPreference": PreferenceOut,
    "DeviceSync": DeviceOut,
    "SyncConflict": ConflictOut,
    "AiSettings": AiSettingsOut,
    "AiCredit": AiCreditOut,
    "AssistAnswer": AssistAnswerOut,
    "KeyStatus": KeyStatusOut,
    "AccessRequest": AccessRequestOut,
    "AccessGrant": AccessGrantOut,
    "BreakGlassNotice": BreakGlassNoticeOut,
    "DiagnosticBundle": DiagnosticBundle,
    "DiagnosticContent": DiagnosticContent,
    # Stage 3 (NEX-196).
    "CustomFieldDefinition": CustomFieldOut,
    "FormDefinition": FormOut,
    "WorkflowDefinition": WorkflowOut,
    "NumberingFormat": NumberingOut,
    "Program": ProgramOut,
    "YearLevel": YearLevelOut,
    "ClassGroup": ClassGroupOut,
    "Subject": SubjectOut,
    "SubjectOffering": SubjectOfferingOut,
    "Learner": LearnerOut,
    "Enrolment": EnrolmentOut,
    "LearnerDocument": LearnerDocumentOut,
    "Household": HouseholdOut,
    "GuardianRelationshipView": GuardianRelationshipOut,
    "AuthorisedPickup": AuthorisedPickupOut,
    "Enquiry": EnquiryOut,
    "Application": ApplicationOut,
    "AdmissionOffer": AdmissionOfferOut,
    "WaitlistEntry": WaitlistEntryOut,
    "EnquiryFormSummary": EnquiryFormSummaryOut,
    "PublicEnquiryForm": PublicEnquiryFormOut,
    "ImportJob": ImportJobOut,
    "ColumnMapping": ColumnMappingOut,
    "ImportRowIssue": ImportRowIssueOut,
    "Room": RoomOut,
    "BellSchedule": BellScheduleOut,
    "TimetableSlot": TimetableSlotOut,
    "TeacherLoad": TeacherLoadOut,
    "AttendanceSession": AttendanceSessionOut,
    "AttendanceMark": AttendanceMarkOut,
    "AttendanceRosterEntry": RosterEntryOut,
    "AttendancePaper": PaperOut,
    "LeaveRequest": LeaveRequestOut,
    "FeeHead": FeeHeadOut,
    "FeeInvoiceRun": InvoiceRunOut,
    "FeeReceipt": ReceiptOut,
    "FeePlan": FeePlanOut,
    "Concession": ConcessionOut,
    "FeeInvoice": FeeInvoiceOut,
    "FeePayment": FeePaymentOut,
    "FeeRefund": FeeRefundOut,
    "LedgerAccount": LedgerAccountOut,
    "JournalEntry": JournalEntryOut,
    "WeightsPreview": WeightsOut,
    "GradebookPaper": GradebookPaperOut,
    "ExamCheck": ExamCheckOut,
    "ExamPrint": ExamPrintOut,
    "ImportComparison": ImportComparisonOut,
    "FinancialYear": FinancialYearOut,
    "FinancialYearClosing": FinancialYearClosingOut,
    "Budget": BudgetOut,
    "GradingScheme": GradingSchemeOut,
    "Rubric": RubricOut,
    "Assessment": AssessmentOut,
    "MarkEntry": MarkEntryOut,
    "Exam": ExamOut,
    "ExamPaper": ExamPaperOut,
    "SeatAssignment": SeatAssignmentOut,
    "HallTicket": HallTicketOut,
    "RevaluationRequest": RevaluationRequestOut,
    "ReportCard": ReportCardOut,
    "ReportCardCheck": ReportCardCheckOut,
    "ReportCardPrint": ReportCardPrintOut,
    "IssuedDocument": IssuedDocumentOut,
    "IssuedDocumentRead": IssuedDocumentReadOut,
    "DocumentPrint": DocumentPrintOut,
    "IdCardPrint": IdCardPrintOut,
    "MessageThread": MessageThreadOut,
    "ThreadMessage": ThreadMessageOut,
    "Notice": NoticeOut,
    "MeetingSlot": MeetingSlotOut,
    "MeetingBooking": MeetingBookingOut,
    "RoleHome": RoleHomeOut,
    "Kpi": KpiOut,
    "Attention": AttentionOut,
    "HomeFigures": FiguresOut,
    "RolloverRun": RolloverRunOut,
    "PromotionDecision": PromotionDecisionOut,
    "DecisionsChanged": DecisionsChangedOut,
    "PromotionDecisionRead": PromotionDecisionReadOut,
    "Rehearsal": RehearsalOut,
    "RunList": RunListOut,
    "RolloverClasses": RolloverClassesOut,
    # Stage 4 (NEX-299): M29-M38, M46, M91.
    "OutcomeFramework": OutcomeFrameworkOut,
    "Outcome": OutcomeOut,
    "OutcomeMapping": OutcomeMappingOut,
    "SyllabusUnit": SyllabusUnitOut,
    "LessonPlan": LessonPlanOut,
    "CoverageEntry": CoverageEntryOut,
    "SyllabusCoverage": SyllabusCoverage,
    "CourseSpace": CourseSpaceOut,
    "CourseModule": CourseModuleOut,
    "CourseItem": CourseItemOut,
    "CourseProgress": CourseProgressOut,
    "DiscussionThread": DiscussionThreadOut,
    "DiscussionPost": DiscussionPostOut,
    "ContentAsset": ContentAssetOut,
    "ContentItem": ContentItemOut,
    "ContentAttempt": ContentAttemptOut,
    "Assignment": AssignmentOut,
    "AssignmentSubmission": AssignmentSubmissionOut,
    "SubmissionFeedback": SubmissionFeedbackOut,
    "AiMarkingSuggestion": AiMarkingSuggestionOut,
    "PeerReview": PeerReviewOut,
    "OriginalitySignal": OriginalitySignalOut,
    "QuestionBank": QuestionBankOut,
    "QuestionItem": QuestionItemOut,
    "QuestionDelivery": QuestionDeliveryOut,
    "OnlineTest": OnlineTestOut,
    "TestAttempt": TestAttemptOut,
    "TestResponse": TestResponseOut,
    "AttemptDelivery": AttemptDeliveryOut,
    "ItemStatistic": ItemStatisticOut,
    "ProctoringSettings": ProctoringSettingsOut,
    "ProctoringSession": ProctoringSessionOut,
    "RecordingSegment": RecordingSegmentOut,
    "ProctoringFlag": ProctoringFlagOut,
    "MasteryRecord": MasteryRecordOut,
    "LearningPath": LearningPathOut,
    "TutorSettings": TutorSettingsOut,
    "TutorSession": TutorSessionOut,
    "TutorMessage": _TutorMessageModel,
    "LiveSession": LiveSessionOut,
    "LiveJoin": LiveJoinOut,
    "LiveRecording": LiveRecordingOut,
    "LiveSummary": LiveSummaryOut,
    "DiaryEntry": DiaryEntryOut,
    "Observation": ObservationOut,
    "MilestoneProgress": MilestoneProgressOut,
    "PickupCheck": PickupCheckOut,
    "RatioSnapshot": RatioSnapshotOut,
    "DaySummary": DaySummaryOut,
    "SupportPlan": SupportPlanOut,
    "SupportGoal": SupportGoalOut,
    "Accommodation": AccommodationOut,
    "SupportSession": SupportSessionOut,
    "GoalProgress": GoalProgressOut,
    "EngagementSnapshot": EngagementSnapshotOut,
    "RiskScore": RiskScoreOut,
    "Intervention": InterventionOut,
    "LearnerMediaConsent": LearnerMediaConsentOut,
    "MediaItem": MediaItemOut,
    "Portfolio": PortfolioOut,
    "PortfolioEntry": PortfolioEntryOut,
    "PortfolioExport": PortfolioExportOut,
    # Stage 4 (NEX-326): M39-M45.
    "CatalogueRecord": CatalogueRecordOut,
    "LibraryCopy": LibraryCopyOut,
    "Loan": LoanOut,
    "Hold": HoldOut,
    "LibraryFine": LibraryFineOut,
    "ReadingRecommendation": ReadingRecommendationOut,
    "TestSeries": TestSeriesOut,
    "TestRank": TestRankOut,
    "Doubt": DoubtOut,
    "DoubtAnswer": DoubtAnswerOut,
    "WeakTopicPlan": WeakTopicPlanOut,
    "ParentReport": ParentReportOut,
    "CatalogueCourse": CatalogueCourseOut,
    "SessionPack": SessionPackOut,
    "PackPurchase": PackPurchaseOut,
    "ClassSession": ClassSessionOut,
    "SessionBooking": SessionBookingOut,
    "LevelExam": LevelExamOut,
    "PracticeFeedback": PracticeFeedbackOut,
    "ProgramRequirement": ProgramRequirementOut,
    "RegistrationWindow": RegistrationWindowOut,
    "ElectiveRegistration": ElectiveRegistrationOut,
    "DegreeAudit": DegreeAuditOut,
    "Thesis": ThesisOut,
    "PathAdvice": PathAdviceOut,
    "StoreProduct": StoreProductOut,
    "Coupon": CouponOut,
    "StoreOrder": StoreOrderOut,
    "StoreSubscription": StoreSubscriptionOut,
    "Affiliate": AffiliateOut,
    "AffiliateConversion": AffiliateConversionOut,
    "Survey": SurveyOut,
    "SurveyResponse": SurveyResponseOut,
    "SurveysAnswered": SurveysAnsweredOut,
    "QuestionResult": QuestionResultOut,
    "ThemeSummary": ThemeSummaryOut,
    "CredentialTemplate": CredentialTemplateOut,
    "IssuedCredential": IssuedCredentialOut,
    "HiddenCredentials": HiddenCredentialsOut,
    "CredentialVerification": CredentialVerificationOut,
    # Stage 5 (NEX-491): M47-M51.
    "Position": PositionOut,
    "StaffEmployment": StaffEmploymentOut,
    "OnboardingTask": OnboardingTaskOut,
    "JobPost": JobPostOut,
    "Applicant": ApplicantOut,
    "CvScreeningSuggestion": CvScreeningSuggestionOut,
    "Interview": InterviewOut,
    "Offer": OfferOut,
    "PayrollRulePack": PayrollRulePackOut,
    "SalaryStructure": SalaryStructureOut,
    "PayRun": PayRunOut,
    "Payslip": PayslipOut,
    "StatutoryFiling": StatutoryFilingOut,
    "BankPaymentFile": BankPaymentFileOut,
    "PayrollAnomalyFlag": PayrollAnomalyFlagOut,
    "FileLink": FileLinkOut,
    "Shift": ShiftOut,
    "ShiftAssignment": ShiftAssignmentOut,
    "StaffClockEvent": StaffClockEventOut,
    "StaffAttendanceDay": StaffAttendanceDayOut,
    "LeaveType": LeaveTypeOut,
    "LeavePolicy": LeavePolicyOut,
    "LeaveBalance": LeaveBalanceOut,
    "StaffLeaveRequest": StaffLeaveRequestOut,
    "AppraisalCycle": AppraisalCycleOut,
    "StaffGoal": StaffGoalOut,
    "StaffObservation": StaffObservationOut,
    "AppraisalReview": AppraisalReviewOut,
    "PdCourse": PdCourseOut,
    "StaffCertification": StaffCertificationOut,
    "AppraisalAiSuggestion": AppraisalAiSuggestionOut,
    "CoverRequest": CoverRequestOut,
    "CoverProposal": CoverProposalOut,
    "CoverAssignment": CoverAssignmentOut,
    "CoverFairnessRule": CoverFairnessRuleOut,
    "CoverLoad": CoverLoadOut,
    # Stage 5 (NEX-492): M57-M59, M63, M71, M72, M87-M90.
    "InventoryStore": InventoryStoreOut,
    "StockItem": StockItemOut,
    "StockMovement": StockMovementOut,
    "StockLevel": StockLevelOut,
    "Asset": AssetOut,
    "AssetDepreciation": AssetDepreciationOut,
    "StockCount": StockCountOut,
    "StockCountLine": StockCountLineOut,
    "AssetAudit": AssetAuditOut,
    "AssetAuditLine": AssetAuditLineOut,
    "StockReorderSuggestion": StockReorderSuggestionOut,
    "Vendor": VendorOut,
    "PurchaseRequisition": PurchaseRequisitionOut,
    "VendorQuote": VendorQuoteOut,
    "ProcurementQuoteComparison": ProcurementQuoteComparisonOut,
    "PurchaseOrder": PurchaseOrderOut,
    "GoodsReceipt": GoodsReceiptOut,
    "VendorInvoice": VendorInvoiceOut,
    "PurchaseThreeWayMatch": PurchaseThreeWayMatchOut,
    "FacilityBooking": FacilityBookingOut,
    "MaintenanceTicket": MaintenanceTicketOut,
    "MaintenancePlan": MaintenancePlanOut,
    "MaintenanceAiTriage": MaintenanceAiTriageOut,
    "ServiceCatalogueItem": ServiceCatalogueItemOut,
    "ServiceRequest": ServiceRequestOut,
    "ServiceRequestEvent": ServiceRequestEventOut,
    "ServiceDeskAiSuggestion": ServiceDeskAiSuggestionOut,
    "ResearchProject": ResearchProjectOut,
    "ResearchGrant": ResearchGrantOut,
    "ResearchBudgetLine": ResearchBudgetLineOut,
    "ResearchPublication": ResearchPublicationOut,
    "ResearchEthicsApproval": ResearchEthicsApprovalOut,
    "AccreditationFramework": AccreditationFrameworkOut,
    "AccreditationCriterion": AccreditationCriterionOut,
    "AccreditationEvidenceLink": AccreditationEvidenceLinkOut,
    "AccreditationSelfStudyReport": AccreditationSelfStudyReportOut,
    "AidSponsor": AidSponsorOut,
    "AidProgramme": AidProgrammeOut,
    "AidApplication": AidApplicationOut,
    "AidMeansTest": AidMeansTestOut,
    "AidAward": AidAwardOut,
    "AidRenewalCheck": AidRenewalCheckOut,
    "AidDisbursement": AidDisbursementOut,
    "AidSponsorReport": AidSponsorReportOut,
    "AidEligibilityMatch": AidEligibilityMatchOut,
    "StatutoryReturnPack": StatutoryReturnPackOut,
    "StatutoryReturnRun": StatutoryReturnRunOut,
    "StatutoryReturnIssue": StatutoryReturnIssueOut,
    "ArchiveRecord": ArchiveRecordOut,
    "ArchiveRecordVersion": ArchiveRecordVersionOut,
    "LabSafetyLogEntry": LabSafetyLogEntryOut,
    "LabRiskCheck": LabRiskCheckOut,
    "EquipmentCalibration": EquipmentCalibrationOut,
    "PracticalCompetency": PracticalCompetencyOut,
    "PracticalLogEntry": PracticalLogEntryOut,
    "PracticalProgress": PracticalProgressOut,
    "GovernanceBody": GovernanceBodyOut,
    "GovernanceMeeting": GovernanceMeetingOut,
    "GovernanceResolution": GovernanceResolutionOut,
    "GovernanceMinutes": GovernanceMinutesOut,
    "GovernanceMinutesAiSummary": GovernanceMinutesAiSummaryOut,
    "Policy": PolicyOut,
    "PolicyVersion": PolicyVersionOut,
    "PolicyAcknowledgement": PolicyAcknowledgementOut,
    # Stage 6 part 1 (NEX-646).
    "VisitorPass": VisitorPassOut,
    "VisitorPhotoUpload": UploadOut,
    "VisitorBadge": VisitorBadgeOut,
    "GateLogEntry": GateLogEntryOut,
    "GateRestriction": GateRestrictionOut,
    "EmergencyEvent": EmergencyEventOut,
    "EmergencyBroadcast": EmergencyBroadcastOut,
    "MusterEntry": MusterEntryOut,
    "Reunification": ReunificationOut,
    "CrisisLogEntry": CrisisLogEntryOut,
    "EmergencyAiDraft": EmergencyAiDraftOut,
    "ClinicVisit": ClinicVisitOut,
    "Allergy": AllergyOut,
    "Immunisation": ImmunisationOut,
    "MedicationOrder": MedicationOrderOut,
    "MedicationAdministration": MedicationAdministrationOut,
    "HealthIncident": HealthIncidentOut,
    "BehaviourPoint": BehaviourPointOut,
    "BehaviourIncident": BehaviourIncidentOut,
    "CounsellingSession": CounsellingSessionOut,
    "SafeguardingCase": SafeguardingCaseOut,
    "SafeguardingChronologyEntry": SafeguardingChronologyEntryOut,
    "RiskSignal": RiskSignalOut,
    "CampusCard": CampusCardOut,
    "Wallet": WalletOut,
    "WalletEntry": WalletEntryOut,
    "TopUp": TopUpOut,
    "SpendingLimit": SpendingLimitOut,
    "AccessTap": AccessTapOut,
    "MenuItem": MenuItemOut,
    "DailyMenu": DailyMenuOut,
    "MealPlan": MealPlanOut,
    "PreOrder": PreOrderOut,
    "PosSale": PosSaleOut,
    "PosSaleRefund": PosSaleRefundOut,
    "DemandForecast": DemandForecastOut,
    "ShopProduct": ShopProductOut,
    "ShopVariant": ShopVariantOut,
    "ShopOrder": ShopOrderOut,
    "ShopSale": ShopSaleOut,
    "RestockSuggestion": RestockSuggestionOut,
    "TransportRoute": TransportRouteOut,
    "Vehicle": VehicleOut,
    "DriverAssignment": DriverAssignmentOut,
    "StopAssignment": StopAssignmentOut,
    "TransportTrip": TransportTripOut,
    "VehiclePosition": VehiclePositionOut,
    "BoardingScan": BoardingScanOut,
    "DelayAlert": DelayAlertOut,
    "RouteSuggestion": RouteSuggestionOut,
    "HealthFile": HealthFileOut,
    "HealthFileUpload": UploadOut,
    "RiskSignalSetting": SettingOut,
    # Stage 6 part 2 (NEX-647).
    "HostelBlock": HostelBlockOut,
    "HostelRoom": HostelRoomOut,
    "BedAllocation": BedAllocationOut,
    "RollCall": RollCallOut,
    "RollCallMark": RollCallMarkOut,
    "OutPass": OutPassOut,
    "MessSubscription": MessSubscriptionOut,
    "AllocationSuggestion": AllocationSuggestionOut,
    "CampusEvent": CampusEventOut,
    "Club": ClubOut,
    "ClubMembership": ClubMembershipOut,
    "EventRegistration": EventRegistrationOut,
    "House": HouseOut,
    "HousePoint": HousePointOut,
    "EventPlanDraft": EventPlanDraftOut,
    "SportTeam": SportTeamOut,
    "Fixture": SportFixtureOut,
    "MatchContribution": MatchContributionOut,
    "TrainingSession": TrainingSessionOut,
    "TrainingAttendance": TrainingAttendanceOut,
    "FitnessRecord": FitnessRecordOut,
    "Trip": TripOut,
    "TripVersion": TripVersionOut,
    "TripAiDraft": TripAiDraftOut,
    "RiskAssessment": RiskAssessmentOut,
    "TripConsent": TripConsentOut,
    "TripPayment": TripPaymentOut,
    "TripRefund": TripRefundOut,
    "TripRefundRun": TripRefundRunOut,
    "TripRollCall": TripRollCallOut,
    "JourneyView": JourneyViewOut,
    "JourneyExceptions": JourneyExceptionsOut,
    "TripGroupsView": TripGroupsViewOut,
    "TripStaysView": TripStaysViewOut,
    "TripMovementsView": TripMovementsViewOut,
    "TripTravelView": TripTravelViewOut,
    "TripReadiness": TripReadinessOut,
    "TripMessages": TripMessagesOut,
    "HiredDriverContacts": HiredDriverContactsOut,
    "TripDriverSheet": TripDriverSheetOut,
    "TripOccasionPrefill": TripOccasionPrefillOut,
    "TripOccasionSync": TripOccasionSyncOut,
    "DayAway": DayAway,
    "StudentBusList": StudentBusListOut,
    "StudentMarkReceipt": StudentMarkReceiptOut,
    "TripConsentFile": TripConsentFileOut,
    "TripMedicalSummary": TripMedicalSummaryOut,
    "TripConsentFileUpload": UploadOut,
    "Recruiter": RecruiterOut,
    "PlacementDrive": PlacementDriveOut,
    "PlacementApplication": PlacementApplicationOut,
    "PlacementOffer": PlacementOfferOut,
    "GuidanceSession": GuidanceSessionOut,
    "ResumeReview": ResumeReviewOut,
    "JobMatch": JobMatchOut,
    "PlacementFile": PlacementFileOut,
    "PlacementFileUpload": UploadOut,
    "Internship": InternshipOut,
    "InternshipHours": InternshipHoursOut,
    "LogbookEntry": LogbookEntryOut,
    "EmployerReview": EmployerReviewOut,
    "LogbookSummary": LogbookSummaryOut,
    "InternationalProfile": InternationalProfileOut,
    "VisaRecord": VisaRecordOut,
    "ExchangeAgreement": ExchangeAgreementOut,
    "ExchangeEnrolment": ExchangeEnrolmentOut,
    "CreditTransfer": CreditTransferOut,
    "MobilityChecklist": MobilityChecklistOut,
    "InternationalFile": InternationalFileOut,
    "InternationalFileUpload": UploadOut,
    "Alumnus": AlumnusOut,
    "AlumniEvent": AlumniEventOut,
    "EndowmentFund": EndowmentFundOut,
    "Campaign": CampaignOut,
    "Donation": DonationOut,
    "DonorSegment": DonorSegmentOut,
    "AppealDraft": AppealDraftOut,
    **STAGE7_MODELS,
}

# Sealed fields that read as null when the value cannot be unsealed (D177); the frozen contract keeps them required.
NULL_WHEN_UNREADABLE: dict[str, frozenset[str]] = {
    "AppraisalAiSuggestion": frozenset({"text"}),
    "GuidanceSession": frozenset({"topic"}),
    "ResumeReview": frozenset({"reasons"}),
    "JobMatch": frozenset({"reasons"}),
    "LogbookEntry": frozenset({"tasks", "learning"}),
    "LogbookSummary": frozenset({"summary", "reasons"}),
    "MobilityChecklist": frozenset({"reasons"}),
}
