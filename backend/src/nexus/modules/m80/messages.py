"""What a device says, signed with its own key (D303). Used by the main server, a campus server and `nexus-device`.

A message is a compact JWS (ES256). Its header names the certificate by fingerprint, so a message proves by itself who
made it and may wait on a campus server for days. Unknown fields are refused: a template, a picture or a match score of
a biometric reader has no place here.
"""

from datetime import datetime, timedelta
from typing import Annotated, Any, Literal, Self

import jwt
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePrivateKey, EllipticCurvePublicKey
from pydantic import Field, model_validator

from nexus.modules.m60.write_router import RecordId, UtcInstant, WriteInput
from nexus.modules.m80.adapters import normalize
from nexus.modules.m80.schemas import Credential, DeniedReason, Direction, Metric, Outcome, SubjectKind

PATH = "/api/v1/device-gateway/messages"
KIND = "nexus-device+jws"
MAX_MESSAGE = 64 * 1024
Number = Annotated[float, Field(ge=-1e15, le=1e15, allow_inf_nan=False)]


class ReadingIn(WriteInput):
    metric: Metric
    value: Number
    recorded_at: UtcInstant


class EventIn(WriteInput):
    """`cardId` for a card of M56; `subjectId` for a visitor pass, a vehicle, or a person enrolled on the reader."""

    client_id: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")]
    direction: Direction
    subject_kind: SubjectKind
    subject_id: RecordId | None = None
    card_id: RecordId | None = None
    credential: Credential
    outcome: Outcome
    denied_reason: DeniedReason | None = None
    occurred_at: UtcInstant
    #: The reader decided on its own, without the main server.
    offline: bool = False

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        if self.card_id is not None and (self.subject_id is not None or self.credential != "card"):
            raise ValueError("a card names its holder by itself")
        if (self.denied_reason is not None) != (self.outcome == "denied"):
            raise ValueError("a reason exactly when the door stayed closed")
        return self


class PositionIn(WriteInput):
    latitude: Annotated[float, Field(ge=-90, le=90)]
    longitude: Annotated[float, Field(ge=-180, le=180)]
    speed_kph: Annotated[float, Field(ge=0, le=200)] | None = None
    at: UtcInstant


class Message(WriteInput):
    _translate = model_validator(mode="before")(normalize)

    sent_at: UtcInstant
    state: Literal["ok", "faulty"] | None = None
    readings: Annotated[list[ReadingIn], Field(max_length=200)] = Field(default_factory=list)
    events: Annotated[list[EventIn], Field(max_length=100)] = Field(default_factory=list)
    positions: Annotated[list[PositionIn], Field(max_length=200)] = Field(default_factory=list)


def sign(key: EllipticCurvePrivateKey, fingerprint: str, content: dict[str, Any]) -> str:
    return jwt.encode(content, key, algorithm="ES256", headers={"kid": fingerprint, "typ": KIND})


def fingerprint_of(token: str) -> str | None:
    """Which certificate the message names; proves nothing yet."""
    if len(token) > MAX_MESSAGE or not token.isascii():
        return None
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        return None
    name = header.get("kid")
    known = header.get("typ") == KIND and header.get("alg") == "ES256" and set(header) == {"alg", "kid", "typ"}
    return name if known and isinstance(name, str) and len(name) == 64 else None


def opened(token: str, certificate: str) -> bytes | None:
    """The content, if the key of this certificate signed it."""
    key = x509.load_pem_x509_certificate(certificate.encode()).public_key()
    if not isinstance(key, EllipticCurvePublicKey):
        return None
    try:
        content: bytes = jwt.PyJWS().decode(token, key, algorithms=["ES256"])
        return content
    except jwt.PyJWTError:
        return None


#: How late a message may arrive after its certificate was replaced or ran out: a campus can be offline for days.
LATE = timedelta(days=7)


def still_good(sent_at: datetime, ends_at: datetime, withdrawn: bool, now: datetime) -> bool:
    """Until the end of the certificate; afterwards only what was sent before, and nothing once it was withdrawn."""
    return now < ends_at or (not withdrawn and sent_at <= ends_at and now <= ends_at + LATE)
