"""M92 live view (`frontend/packages/contracts/src/camera-viewers.ts`). No answer names a recorder."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m51.schemas import ClockTime
from nexus.modules.m60.write_router import RecordId, WriteInput
from nexus.modules.m92.schemas import PlaceKind


class ViewingRow(Contract):
    id: str
    tenant_id: str
    institution_id: str
    campus_id: str
    camera_id: str
    viewer_id: str
    staff_profile_id: str
    started_at: datetime
    connected_at: datetime | None
    ended_at: datetime | None
    end_reason: Literal["closed", "access_ended", "hours_over", "lost"] | None


class ViewingOut(ViewingRow):
    staff_name: str
    camera_name: str


class AccessCamera(Contract):
    id: str
    name: str
    place_kind: PlaceKind


class AccessChoice(Contract):
    id: str
    campus_name: str
    chosen_by_name: str
    weekdays: list[int]
    start_time: ClockTime
    end_time: ClockTime
    from_: date = Field(alias="from")
    to: date
    #: `later`: outside the chosen days and hours. `stopped`: the person's roles or the school's lock do not allow it.
    state: Literal["now", "later", "stopped"]
    cameras: list[AccessCamera]


class AccessOut(Contract):
    #: The school has a video server.
    ready: bool
    choices: list[AccessChoice]


class ViewingIn(WriteInput):
    camera_id: RecordId


class ConnectIn(WriteInput):
    #: What the browser can receive (SDP). It is passed on and never kept.
    offer: Annotated[str, Field(min_length=1, max_length=20_000)]


class ConnectOut(Contract):
    answer: str | None
    #: Why there is no picture.
    problem: Literal["no_picture", "not_set_up"] | None
