"""Creating, correcting and enrolling learners (M13, NEX-793)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized, require
from nexus.modules.m13 import changes, writes
from nexus.modules.m13.models import Learner
from nexus.modules.m13.schemas import (
    DuplicateCheckIn,
    EnrolmentIn,
    EnrolmentOut,
    LearnerChangeIn,
    LearnerCreatedOut,
    LearnerIn,
    LearnerMatchesOut,
    LearnerOut,
    LearnerUpdateIn,
)
from nexus.modules.m13.service import learner_access, learner_records
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1/learners", tags=["m13 learner records"])
Manager = Annotated[Authorized, Depends(require(writes.MANAGE, "M13", people_only=True), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Raw = Annotated[Any, Body()]


async def _shown(auth: Authorized, row: Learner, cipher: FieldCipher) -> LearnerOut:
    """The saved learner as this person may read it."""
    return (await learner_records(await learner_access(auth), [row], cipher, row.id))[0]


@router.post("/duplicate-check")
async def duplicate_check(auth: Manager, body: Raw) -> LearnerMatchesOut:
    """A `POST`, so that no name or date of birth stands in a URL or a log."""
    return await writes.find_matches(auth, parse_body(DuplicateCheckIn, body))


@router.post("", status_code=201)
async def create(auth: Manager, body: Raw, cipher: Cipher) -> LearnerCreatedOut:
    learner, enrolment = await writes.create_learner(auth, parse_body(LearnerIn, body))
    return LearnerCreatedOut(learner=await _shown(auth, learner, cipher), enrolment=enrolment)


@router.put("/{learner_id}")
async def update(auth: Manager, learner_id: str, body: Raw, cipher: Cipher) -> LearnerOut:
    row = await writes.update_learner(auth, learner_id, parse_body(LearnerUpdateIn, body))
    return await _shown(auth, row, cipher)


@router.post("/{learner_id}/changes")
async def change(auth: Manager, learner_id: str, body: Raw, cipher: Cipher) -> LearnerOut:
    row = await changes.change(auth, learner_id, parse_body(LearnerChangeIn, body))
    return await _shown(auth, row, cipher)


@router.post("/{learner_id}/enrolments", status_code=201)
async def enrol(auth: Manager, learner_id: str, body: Raw) -> EnrolmentOut:
    return await writes.enrol(auth, learner_id, parse_body(EnrolmentIn, body))
