"""Admissions a staff right reaches: by the campus of the enquiry, or the whole institution when none was chosen."""

from sqlalchemy import Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m01.places import in_places
from nexus.modules.m12.models import Application, Enquiry


def enquiries_at(auth: Authorized, permission: str) -> Select[str]:
    return select(Enquiry.id).where(in_places(auth, permission, Enquiry.institution_id, Enquiry.campus_id))


def applications_at(auth: Authorized, permission: str) -> Select[str]:
    """As `m12/writes.py` decides about an application: its institution, or the campus of its enquiry."""
    return (
        select(Application.id)
        .outerjoin(Enquiry, Enquiry.id == Application.enquiry_id)
        .where(in_places(auth, permission, Application.institution_id, Enquiry.campus_id))
    )
