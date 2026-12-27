"""Asks one recorder how it is (NEX-867, D348). It reads only: nothing on the recorder is changed.

ONVIF names as in Core 26.06, Imaging 22.06 and Recording Search 26.06. The password goes out as an HTTP digest, never
as text. Every call goes to the saved address and port: a redirect or another host in an answer is not followed.
What a recorder does not report stays `None`, which never counts as fine.
"""

import asyncio
import logging
from collections.abc import Iterator
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from typing import Literal
from urllib.parse import urlsplit
from xml.etree import ElementTree as xml

import httpx2

Health = Literal["ok", "unreachable", "sign_in_refused"]
Reports = Literal["clock", "signal", "picture", "recording"]
WHOLE_CHECK = 10.0
MAX_ANSWER = 2_000_000
#: Many recorders save only when something moves, so a shorter silence says nothing.
NO_RECORDING = timedelta(hours=24)

_DEVICE = "http://www.onvif.org/ver10/device/wsdl"
_MEDIA = "http://www.onvif.org/ver10/media/wsdl"
_EVENTS = "http://www.onvif.org/ver10/events/wsdl"
_SEARCH = "http://www.onvif.org/ver10/search/wsdl"
_COVERED = ("ImageTooDark", "ImageTooBright", "ImageTooBlurry", "GlobalSceneChange")
_quiet: ContextVar[bool] = ContextVar("recorder_call", default=False)


def _unless_quiet(_: logging.LogRecord) -> bool:
    return not _quiet.get()


# The client library writes every address it calls to its log.
for _name in ("httpx2", "httpcore2.connection", "httpcore2.http11"):
    logging.getLogger(_name).addFilter(_unless_quiet)


@dataclass(frozen=True)
class Access:
    address: str
    port: int
    username: str = field(repr=False)
    password: str = field(repr=False)
    video_path: str | None = field(default=None, repr=False)


@dataclass
class Seen:
    """One channel; `None` = the recorder does not say."""

    lost: bool | None = None
    covered: bool | None = None
    gap: bool | None = None


@dataclass
class Report:
    health: Health
    clock_offset: int | None = None
    channels: dict[int, Seen] = field(default_factory=dict)

    @property
    def reports(self) -> list[Reports]:
        seen = list(self.channels.values())
        found: list[tuple[Reports, bool]] = [
            ("clock", self.clock_offset is not None),
            ("signal", any(row.lost is not None for row in seen)),
            ("picture", any(row.covered is not None for row in seen)),
            ("recording", any(row.gap is not None for row in seen)),
        ]
        return [name for name, known in found if known]


class Refused(Exception):
    """The recorder does not accept the sign-in."""


class Unusable(Exception):
    """An answer that is no answer: a fault, not XML, too long."""


def _parse(raw: bytes) -> xml.Element:
    # No document type, so no entity can grow or read a file.
    if b"<!DOCTYPE" in raw.replace(b"\x00", b""):
        raise Unusable
    try:
        return xml.fromstring(raw)  # noqa: S314
    except (xml.ParseError, ValueError, LookupError):
        raise Unusable from None


def _text(node: xml.Element, name: str) -> str:
    found = node.find(f".//{{*}}{name}")
    return (found.text or "").strip() if found is not None else ""


def _instant(value: str) -> datetime | None:
    try:
        at = datetime.fromisoformat(value)
        return at.replace(tzinfo=UTC) if at.tzinfo is None else at.astimezone(UTC)
    except (ValueError, OverflowError):
        return None


class Onvif:
    def __init__(self, http: httpx2.AsyncClient, access: Access) -> None:
        self._http, self._access = http, access
        self._digest = httpx2.DigestAuth(access.username, access.password)

    async def call(self, path: str, body: str, *, action: str = "", signed: bool = True) -> xml.Element:
        if not path.startswith("/") or path.startswith("//"):
            raise Unusable
        head = f'<a:Action xmlns:a="http://www.w3.org/2005/08/addressing">{action}</a:Action>' if action else ""
        envelope = (
            '<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">'
            f"<s:Header>{head}</s:Header><s:Body>{body}</s:Body></s:Envelope>"
        )
        async with self._http.stream(
            "POST",
            f"http://{self._access.address}:{self._access.port}{path}",
            content=envelope.encode(),
            headers={"Content-Type": "application/soap+xml; charset=utf-8", "User-Agent": "NexusCampus"},
            auth=self._digest if signed else None,
            follow_redirects=False,
        ) as response:
            raw = b""
            async for part in response.aiter_bytes():
                raw += part
                if len(raw) > MAX_ANSWER:
                    raise Unusable
            if response.status_code == 401 or (response.status_code >= 400 and b"NotAuthorized" in raw):
                raise Refused
            if response.status_code != 200:
                raise Unusable
        return _parse(raw)


def _path(address: str) -> str:
    """Where a service is on the same recorder. Its host and port are never taken from an answer."""
    try:
        parts = urlsplit(address.strip())
    except ValueError:
        return ""
    return f"{parts.path}?{parts.query}" if parts.query else parts.path


async def _clock(onvif: Onvif) -> int | None:
    answer = await onvif.call("/onvif/device_service", f'<GetSystemDateAndTime xmlns="{_DEVICE}"/>', signed=False)
    utc = answer.find(".//{*}UTCDateTime")
    if utc is None:
        return None
    try:
        parts = [int(_text(utc, name)) for name in ("Year", "Month", "Day", "Hour", "Minute", "Second")]
        at = datetime(parts[0], parts[1], parts[2], parts[3], parts[4], min(parts[5], 59), tzinfo=UTC)
    except ValueError:
        return None
    return round((at - datetime.now(UTC)).total_seconds())


async def _sources(onvif: Onvif, path: str) -> dict[str, tuple[int, set[str]]]:
    """Video source → its channel (its order on the recorder) and the profiles that show it."""
    answer = await onvif.call(path, f'<GetProfiles xmlns="{_MEDIA}"/>')
    found: dict[str, tuple[int, set[str]]] = {}
    for profile in answer.iterfind(".//{*}Profiles"):
        source = _text(profile, "SourceToken")
        if source:
            entry = found.setdefault(source, (len(found) + 1, set()))
            entry[1].add(profile.get("token", ""))
    return found


def _states(answer: xml.Element) -> Iterator[tuple[str, str, bool]]:
    for note in answer.iterfind(".//{*}NotificationMessage"):
        items = {item.get("Name", ""): item.get("Value", "") for item in note.iterfind(".//{*}SimpleItem")}
        state = items.get("State", "").lower()
        if state in ("true", "false", "1", "0"):
            source = items.get("Source") or items.get("VideoSourceToken", "")
            yield _text(note, "Topic"), source, state in ("true", "1")


async def _pictures(onvif: Onvif, path: str, sources: dict[str, tuple[int, set[str]]], report: Report) -> None:
    """A new subscription first tells how every property stands now; it is ended at once."""
    port = f"{_EVENTS}/EventPortType/CreatePullPointSubscriptionRequest"
    made = await onvif.call(
        path,
        f'<CreatePullPointSubscription xmlns="{_EVENTS}"><InitialTerminationTime>PT1M</InitialTerminationTime>'
        "</CreatePullPointSubscription>",
        action=port,
    )
    reference = made.find(".//{*}SubscriptionReference")
    point = _path(_text(reference, "Address")) if reference is not None else ""
    try:
        for _ in range(5):
            answer = await onvif.call(
                point,
                f'<PullMessages xmlns="{_EVENTS}"><Timeout>PT1S</Timeout><MessageLimit>100</MessageLimit>'
                "</PullMessages>",
                action=f"{_EVENTS}/PullPointSubscription/PullMessagesRequest",
            )
            states = list(_states(answer))
            for topic, source, on in states:
                if source not in sources:
                    continue
                seen = report.channels[sources[source][0]]
                names = topic.split("/")
                if "SignalLoss" in names:
                    seen.lost = on
                elif any(name in names for name in _COVERED):
                    # Several of these may be told for one camera; one that is on is enough.
                    seen.covered = on or bool(seen.covered)
            if answer.find(".//{*}NotificationMessage") is None:
                break
    finally:
        if point:
            await onvif.call(
                point,
                '<Unsubscribe xmlns="http://docs.oasis-open.org/wsn/b-2"/>',
                action="http://docs.oasis-open.org/wsn/bw-2/SubscriptionManager/UnsubscribeRequest",
            )


async def _recordings(onvif: Onvif, path: str, sources: dict[str, tuple[int, set[str]]], report: Report) -> None:
    started = await onvif.call(
        path,
        f'<FindRecordings xmlns="{_SEARCH}"><Scope/><KeepAliveTime>PT10S</KeepAliveTime></FindRecordings>',
    )
    token = _text(started, "SearchToken")
    if not token:
        return
    asked = xml.Element("GetRecordingSearchResults", {"xmlns": _SEARCH})
    xml.SubElement(asked, "SearchToken").text = token
    xml.SubElement(asked, "WaitTime").text = "PT2S"
    newest: dict[int, bool] = {}
    clock = datetime.now(UTC) + timedelta(seconds=report.clock_offset or 0)
    for _ in range(5):
        answer = await onvif.call(path, xml.tostring(asked, encoding="unicode"))
        for info in answer.iterfind(".//{*}RecordingInformation"):
            origin = _text(info, "SourceId")
            channel = next((n for key, (n, profiles) in sources.items() if origin == key or origin in profiles), None)
            if not origin or channel is None:
                continue
            latest = _instant(_text(info, "LatestRecording"))
            fresh = latest is not None and clock - latest < NO_RECORDING
            works = _text(info, "RecordingStatus") == "Recording" and fresh
            newest[channel] = newest.get(channel, False) or works
        if _text(answer, "SearchState") == "Completed":
            for channel, works in newest.items():
                report.channels[channel].gap = not works
            return


async def _onvif(http: httpx2.AsyncClient, access: Access) -> Report:
    onvif = Onvif(http, access)
    report = Report("ok", clock_offset=await _clock(onvif))
    answer = await onvif.call(
        "/onvif/device_service",
        f'<GetServices xmlns="{_DEVICE}"><IncludeCapability>false</IncludeCapability></GetServices>',
    )
    services = {_text(row, "Namespace"): _path(_text(row, "XAddr")) for row in answer.iterfind(".//{*}Service")}
    if _MEDIA not in services:
        return report
    sources = await _sources(onvif, services[_MEDIA])
    report.channels = {channel: Seen() for channel, _ in sources.values()}
    for namespace, ask in ((_EVENTS, _pictures), (_SEARCH, _recordings)):
        if namespace in services:
            try:
                await ask(onvif, services[namespace], sources, report)
            except (Unusable, httpx2.HTTPError):
                continue  # this part is not reported; the rest still counts
    return report


async def _rtsp(access: Access) -> Report:
    """Whether it answers, and its clock when it says so. An RTSP recorder tells nothing else."""
    reader, writer = await asyncio.open_connection(access.address, access.port, limit=16_384)
    try:
        writer.write(f"OPTIONS rtsp://{access.address}:{access.port}/ RTSP/1.0\r\nCSeq: 1\r\n\r\n".encode())
        await writer.drain()
        head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1").split("\r\n")
    finally:
        writer.close()
    if not head[0].startswith("RTSP/"):
        return Report("unreachable")
    for line in head[1:]:
        name, _, value = line.partition(":")
        if name.strip().lower() == "date":
            try:
                at = parsedate_to_datetime(value.strip())
                at = at.replace(tzinfo=UTC) if at.tzinfo is None else at
                return Report("ok", clock_offset=round((at - datetime.now(UTC)).total_seconds()))
            except (ValueError, OverflowError):
                break
    return Report("ok")


async def ask(http: httpx2.AsyncClient, protocol: str, access: Access) -> Report:
    mark = _quiet.set(True)
    try:
        async with asyncio.timeout(WHOLE_CHECK):
            return await (_onvif(http, access) if protocol == "onvif" else _rtsp(access))
    except Refused:
        return Report("sign_in_refused")
    except (Unusable, httpx2.HTTPError, OSError, TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
        return Report("unreachable")
    finally:
        _quiet.reset(mark)
