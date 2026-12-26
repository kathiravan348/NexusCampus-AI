"""Strict adapter batches. Convert only the signed payload. Simulations use generated records."""

from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from pydantic import Field, ValidationError

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import UtcInstant, WriteInput
from nexus.modules.m80.schemas import Credential, DeniedReason, Direction, Outcome

Kind = Literal["gate", "tracker", "attendance"]
Reference = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")]


class Gate(WriteInput):
    reference: Reference
    at: UtcInstant
    direction: Direction
    credential: Credential
    result: Outcome
    reason: DeniedReason | None = None
    offline: bool = False


class Tracker(WriteInput):
    at: UtcInstant
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lon: float = Field(ge=-180, le=180, allow_inf_nan=False)
    kph: float | None = Field(default=None, ge=0, le=200, allow_inf_nan=False)


class Attendance(WriteInput):
    reference: Reference
    at: UtcInstant
    machine_code: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    direction: Direction
    result: Literal["matched", "rejected"]


class Batch(WriteInput):
    sent_at: UtcInstant
    adapter: Kind
    records: list[dict[str, Any]] = Field(min_length=1, max_length=100)


def normalize(value: Any) -> Any:
    if not isinstance(value, dict) or "adapter" not in value:
        return value
    batch = Batch.model_validate(value)
    if batch.adapter == "attendance":
        # Only the dedicated, authorised reader pipeline may consume these.
        raise ValueError("Dedicated attendance reader required")
    if batch.adapter == "gate":
        events = []
        for raw in batch.records:
            g = Gate.model_validate(raw)
            events.append(
                {
                    "clientId": g.reference,
                    "direction": g.direction,
                    "subjectKind": "visitor",
                    "occurredAt": raw["at"],
                    "credential": g.credential,
                    "outcome": g.result,
                    "deniedReason": g.reason,
                    "offline": g.offline,
                }
            )
        return {"events": events, "sentAt": value["sentAt"]}
    positions = []
    for raw in batch.records:
        point = Tracker.model_validate(raw)
        positions.append({"at": raw["at"], "latitude": point.lat, "longitude": point.lon, "speedKph": point.kph})
    return {"positions": positions, "sentAt": value["sentAt"]}


class Simulation(WriteInput):
    adapter: Kind
    scenario: Literal["normal", "duplicate", "invalid"]


class Report(Contract):
    adapter: Kind
    accepted: int
    duplicates: int
    rejected: int


def simulate(body: Simulation) -> Report:
    from nexus.modules.m80.messages import Message

    now = datetime.now(UTC)
    seen = set()
    duplicates = rejected = 0
    for index in range(3):
        n = 0 if index == 2 and body.scenario == "duplicate" else index
        at = (now - timedelta(seconds=3 - n)).isoformat().replace("+00:00", "Z")
        sample: dict[str, Any] = {"at": at, "reference": f"example-{n}", "direction": "in"}
        if body.adapter == "attendance":
            sample.update(machineCode="sample", result="matched")
        elif body.adapter == "gate":
            sample.update(credential="qr", result="granted")
        else:
            sample = {"at": at, "lat": 12.0, "lon": 80.0, "kph": 30}
        if index == 2 and body.scenario == "invalid":
            sample["unexpected"] = True
        try:
            if body.adapter == "attendance":
                Attendance.model_validate(sample)
            else:
                Message.model_validate({"adapter": body.adapter, "sentAt": at, "records": [sample]})
        except ValidationError:
            rejected += 1
            continue
        key = sample.get("reference", at)
        if key in seen:
            duplicates += 1
        seen.add(key)
    return Report(adapter=body.adapter, accepted=len(seen), duplicates=duplicates, rejected=rejected)
