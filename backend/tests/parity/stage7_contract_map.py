"""Stage 7 contracts → the campus API models that serve them (NEX-705)."""

from pydantic import BaseModel

from nexus.modules.m73 import schemas as m73
from nexus.modules.m74 import run_schemas as run_schemas_m74
from nexus.modules.m74 import schemas as m74
from nexus.modules.m75 import schemas as m75
from nexus.modules.m76 import runtime as runtime_m76
from nexus.modules.m76 import schemas as m76
from nexus.modules.m77 import schemas as m77
from nexus.modules.m78 import schemas as m78
from nexus.modules.m79 import schemas as m79
from nexus.modules.m80 import schemas as m80
from nexus.modules.m81 import schemas as m81
from nexus.modules.m82 import schemas as m82
from nexus.modules.m92 import incident_schemas as m92_incident
from nexus.modules.m92 import schemas as m92
from nexus.modules.m92 import viewing_schemas as m92_viewing

STAGE7_MODELS: dict[str, type[BaseModel]] = {
    "CameraRecorder": m92.RecorderOut,
    "Camera": m92.CameraOut,
    "CameraProblem": m92.ProblemOut,
    "CameraClassroomRule": m92.ClassroomRuleOut,
    "CameraViewer": m92.ViewerRow,
    "CameraViewing": m92_viewing.ViewingRow,
    "CameraIncident": m92_incident.IncidentOut,
    "CameraIncidentCheck": m92_incident.CheckRow,
    "CameraPlaces": m92.PlacesOut,
    "GroupKpiValue": m73.KpiValueOut,
    "SharedCatalogueItem": m73.CatalogueItemOut,
    "CatalogueAdoption": m73.AdoptionOut,
    "InheritedSetting": m73.GroupSettingOut,
    "SettingOverride": m73.SettingOverrideOut,
    "FranchiseAgreement": m73.AgreementOut,
    "RoyaltyStatement": m73.StatementOut,
    "ComparisonSuggestion": m73.ComparisonOut,
    "Dataset": m74.DatasetOut,
    "ReportDefinition": m74.ReportOut,
    "ReportRun": m74.RunOut,
    "ReportSchedule": m74.ScheduleOut,
    "Dashboard": m74.DashboardOut,
    "NlReportDraft": m74.DraftOut,
    "ReportResult": run_schemas_m74.ResultOut,
    "ApiClient": m75.ApiClientOut,
    "ApiClientSecretIssued": m75.ApiClientSecretOut,
    "WebhookSubscription": m75.WebhookOut,
    "WebhookSecretIssued": m75.WebhookSecretOut,
    "WebhookDelivery": m75.DeliveryOut,
    "IntegrationConnection": m75.ConnectionOut,
    "SyncJob": m75.SyncJobOut,
    "MappingSet": m75.MappingSetOut,
    "MappingSuggestion": m75.SuggestionOut,
    "MarketplaceExtension": m76.ExtensionOut,
    "ExtensionVersion": m76.ExtensionVersionOut,
    "ExtensionReview": m76.ExtensionReviewOut,
    "ExtensionInstall": m76.ExtensionInstallOut,
    "InstalledExtension": runtime_m76.InstalledExtensionOut,
    "ExtensionFrame": runtime_m76.ExtensionFrameOut,
    "Site": m78.SiteOut,
    "SitePage": m78.PageOut,
    "PageDraftSuggestion": m78.PageDraftOut,
    "MobileAppProfile": m77.ProfileOut,
    "MobileAppSigningKeyRef": m77.SigningKeyOut,
    "MobileAppBuild": m77.BuildOut,
    "MobileAppStoreListing": m77.ListingOut,
    "MobileAppRelease": m77.ReleaseOut,
    "EdgeNode": m79.NodeOut,
    "EdgeEnrolment": m79.EnrolmentOut,
    "EdgeCodeIssued": m79.CodeOut,
    "EdgeHealth": m79.HealthOut,
    "EdgeSyncConflict": m79.ConflictOut,
    "IotDevice": m80.DeviceOut,
    "IotDeviceIdentity": m80.IdentityOut,
    "IotReading": m80.ReadingOut,
    "IotAccessEvent": m80.AccessEventOut,
    "IotEnergyMeter": m80.MeterOut,
    "IotEnergySuggestion": m80.SuggestionOut,
    "IotEdgeNodeOption": m80.ServerOption,
    "EsgResourceRecord": m81.RecordOut,
    "EsgEmissionFactor": m81.FactorOut,
    "EsgCarbonReport": m81.ReportOut,
    "EsgReportDraftSuggestion": m81.DraftOut,
    "DataResidencyReport": m82.ResidencyReportOut,
}
