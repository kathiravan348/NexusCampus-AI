"""M82 answers that are not the public trust centre itself."""

from datetime import datetime

from nexus.core.public_trust import Region, ResidencyStore
from nexus.core.schemas import Contract


class ResidencyReportOut(Contract):
    """Only for this tenant's own staff; never on a public page (D216 rule 10)."""

    tenant_id: str
    home_region: Region
    generated_at: datetime
    stores: list[ResidencyStore]
    outside_home_region: bool
    sub_processor_ids: list[str]
    report_file_id: str | None


class FileLinkOut(Contract):
    url: str
    expires_at: datetime
