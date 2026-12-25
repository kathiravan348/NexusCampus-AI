"""Wellbeing records a staff right reaches: those of the learners at its places (NEX-881)."""

from sqlalchemy import ColumnElement, false, select

from nexus.core.models import Base
from nexus.core.permissions import Authorized
from nexus.modules.m15.places import learners_at
from nexus.modules.m62.models import (
    BehaviourIncident,
    BehaviourIncidentLearner,
    BehaviourPoint,
    CounsellingSession,
    RiskSignal,
    SafeguardingCase,
    SafeguardingChronologyEntry,
)

LEARNER_ROWS = (BehaviourPoint, CounsellingSession, RiskSignal, SafeguardingCase)


def reaches(auth: Authorized, model: type[Base], right: str) -> ColumnElement[bool]:
    learners = learners_at(auth, right)
    if model is BehaviourIncident:  # one learner in reach is enough; the others are not named
        incidents = select(BehaviourIncidentLearner.incident_id).where(
            BehaviourIncidentLearner.learner_id.in_(learners)
        )
        return BehaviourIncident.id.in_(incidents)
    if model is SafeguardingChronologyEntry:
        cases = select(SafeguardingCase.id).where(SafeguardingCase.learner_id.in_(learners))
        return SafeguardingChronologyEntry.case_id.in_(cases)
    for known in LEARNER_ROWS:
        if model is known:
            return known.learner_id.in_(learners)
    return false()
