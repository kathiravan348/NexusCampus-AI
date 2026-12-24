"""One academic year name per institution (NEX-787): years can now be created, not only edited."""

from alembic import op
from sqlalchemy import text

revision = "0155_first_calendar"
down_revision = "0154_held_writes_sealed"
branch_labels = None
depends_on = None

NAME = "uq_academic_calendars_institution_id_academic_year"


def upgrade() -> None:
    twice = op.get_bind().execute(
        text(
            "SELECT count(*) FROM (SELECT 1 FROM academic_calendars "
            "GROUP BY institution_id, academic_year HAVING count(*) > 1) d"
        )
    )
    if twice.scalar_one():
        raise RuntimeError("An institution has two academic years with one name: rename one, then upgrade again.")
    op.create_unique_constraint(NAME, "academic_calendars", ["institution_id", "academic_year"])


def downgrade() -> None:
    op.drop_constraint(NAME, "academic_calendars", type_="unique")
