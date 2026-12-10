"""M48 contract models (shapes and names as the frozen `payroll.ts`, NEX-442)."""

from datetime import date, datetime
from typing import Literal, Self

from nexus.core.schemas import Contract
from nexus.core.storage import FetchLink


class PayComponentOut(Contract):
    code: str
    name: str
    kind: Literal["earning", "deduction", "employer_cost"]
    basis: Literal["fixed", "percent_of_basic", "rule_pack"]
    taxable: bool


class PayrollRulePackOut(Contract):
    id: str
    country_code: str
    version: int
    effective_from: date
    effective_to: date | None
    source: str
    demo: bool
    components: list[PayComponentOut]
    created_at: datetime


class SalaryLineOut(Contract):
    component_code: str
    amount: int | None = None
    percent: float | None = None


class SalaryStructureOut(Contract):
    id: str
    tenant_id: str
    staff_employment_id: str
    rule_pack_id: str
    currency: str
    effective_from: date
    lines: list[SalaryLineOut]
    created_at: datetime
    updated_at: datetime


class PayRunOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    period_start: date
    period_end: date
    pay_date: date
    currency: str
    status: Literal["draft", "calculated", "approved", "paid", "cancelled"]
    staff_count: int
    gross_total: int
    deduction_total: int
    net_total: int
    approved_by_staff_profile_id: str | None
    approved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class PayslipLineOut(Contract):
    component_code: str
    kind: Literal["earning", "deduction"]
    amount: int


class PayslipOut(Contract):
    id: str
    tenant_id: str
    pay_run_id: str
    staff_employment_id: str
    currency: str
    lines: list[PayslipLineOut]
    gross: int
    deductions: int
    net: int
    paid_days: float
    loss_of_pay_days: float
    bank_account_last4: str | None
    file: str | None
    published_at: datetime | None
    created_at: datetime


class FileLinkOut(Contract):
    url: str
    expires_at: datetime

    @classmethod
    def from_link(cls, link: FetchLink) -> Self:
        return cls.model_validate(link, from_attributes=True)
