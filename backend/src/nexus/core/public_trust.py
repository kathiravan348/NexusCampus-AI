"""The public trust centre as Nexus Control publishes it (`frontend/packages/contracts/src/trust.ts`, D240, D269).

Platform content only: never a tenant, an institution or a person. Control keeps it; installations show a copy.
"""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, AwareDatetime, Field, StringConstraints, model_validator

from nexus.core.schemas import Contract

Region = Literal["in", "eu", "us", "me", "apac"]
Country = Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")]
Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Code = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
Message = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
ServiceState = Literal["operational", "degraded", "partial_outage", "major_outage", "maintenance"]
IncidentState = Literal["investigating", "identified", "monitoring", "resolved"]
Standard = Literal["iso_27001", "iso_27701", "soc2_type2", "gdpr", "dpdp", "other"]
WORST_LAST: tuple[ServiceState, ...] = ("operational", "maintenance", "degraded", "partial_outage", "major_outage")
MAX_REPORT_BYTES = 10 * 1024 * 1024


def _unique[Item](values: list[Item]) -> list[Item]:
    if len(set(values)) != len(values):
        raise ValueError("Values must be unique")
    return values


Codes = Annotated[list[Code], Field(min_length=1, max_length=50), AfterValidator(_unique)]


class ServiceComponent(Contract):
    code: Code
    name_key: Annotated[str, StringConstraints(pattern=r"^[a-z][a-zA-Z0-9.]{2,127}$")]
    region: Region
    status: ServiceState


class ServiceStatus(Contract):
    generated_at: AwareDatetime
    overall: ServiceState
    components: Annotated[list[ServiceComponent], Field(min_length=1, max_length=50)]

    @classmethod
    def of(cls, components: list[ServiceComponent], now: datetime) -> Self:
        """The overall state is always the worst part's (D269)."""
        worst = max(components, key=lambda part: WORST_LAST.index(part.status))
        return cls(generated_at=now, overall=worst.status, components=components)


class IncidentUpdate(Contract):
    at: AwareDatetime
    status: IncidentState
    message: Message


class _IncidentShape(Contract):
    title: Name
    impact: Literal["minor", "major", "critical", "maintenance"]
    component_codes: Codes


class StatusIncident(_IncidentShape):
    id: Id
    status: IncidentState
    started_at: AwareDatetime
    resolved_at: AwareDatetime | None
    updates: Annotated[list[IncidentUpdate], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if (self.status == "resolved") != (self.resolved_at is not None):
            raise ValueError("Only resolved incidents have a resolution time")
        if self.resolved_at is not None and self.resolved_at < self.started_at:
            raise ValueError("Resolution cannot precede the start")
        times = [update.at for update in self.updates]
        if times != sorted(times) or self.updates[-1].status != self.status:
            raise ValueError("Updates must be in order and end with the state of the incident")
        return self


class IncidentIn(_IncidentShape):
    message: Message


class IncidentUpdateIn(Contract):
    status: IncidentState
    message: Message


class ComponentStateIn(Contract):
    status: ServiceState


class CertificationIn(Contract):
    standard: Standard
    name: Name
    issuer: Name
    status: Literal["planned", "in_progress", "certified", "expired"]
    valid_from: date | None
    valid_until: date | None
    report_access: Literal["public", "nda", "none"]


class Certification(CertificationIn):
    id: Id
    report_file_id: Id | None

    def problem(self) -> str | None:
        """The first field that does not fit the others, or None."""
        dated = self.status in ("certified", "expired")
        if dated != (self.valid_from is not None):
            return "validFrom"
        if dated != (self.valid_until is not None):
            return "validUntil"
        if self.valid_from and self.valid_until and self.valid_until <= self.valid_from:
            return "validUntil"
        if self.report_file_id is not None and self.status != "certified":
            return "reportFileId"
        return "reportAccess" if (self.report_access == "none") != (self.report_file_id is None) else None

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if (path := self.problem()) is not None:
            raise ValueError(f"{path} does not fit the other fields")
        return self

    def is_open_to_all(self, today: date) -> bool:
        """Anyone may read a public report while its certificate is valid (D269)."""
        return self.report_access == "public" and self.valid_until is not None and self.valid_until >= today


class SubProcessor(Contract):
    id: Id
    name: Name
    purpose: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    data_categories: Annotated[
        list[Literal["account", "usage", "learner_record", "contact", "billing", "logs"]],
        Field(min_length=1, max_length=20),
        AfterValidator(_unique),
    ]
    countries: Annotated[list[Country], Field(min_length=1, max_length=20), AfterValidator(_unique)]
    regions: Annotated[list[Region], Field(min_length=1, max_length=5), AfterValidator(_unique)]
    since: date
    until: date | None

    @model_validator(mode="after")
    def _ends_later(self) -> Self:
        if self.until is not None and self.until <= self.since:
            raise ValueError("until must follow since")
        return self


class ResidencyStore(Contract):
    """Where one kind of store of an installation is; its operator states it, nothing is guessed."""

    kind: Literal["database", "object_storage", "backup", "search", "cache", "logs"]
    region: Region
    country: Country
    encrypted_at_rest: Literal[True]


class PublicTrust(Contract):
    """All of it in one answer: `GET /control/api/v1/public/trust`."""

    status: ServiceStatus
    incidents: Annotated[list[StatusIncident], Field(max_length=200)]
    certifications: Annotated[list[Certification], Field(max_length=100)]
    sub_processors: Annotated[list[SubProcessor], Field(max_length=200)]
