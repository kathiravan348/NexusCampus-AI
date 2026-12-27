"""Where the live stream of one channel is (NEX-869, D350). The result holds the sign-in: it goes to the video
server and nowhere else."""

import asyncio
from dataclasses import dataclass
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree as xml

import httpx2

from nexus.modules.m92.probe import _DEVICE, _MEDIA, WHOLE_CHECK, Access, Onvif, Refused, Unusable, _path, _quiet, _text

_SCHEMA = "http://www.onvif.org/ver10/schema"
#: Enough to see what happens, and light for the network of a school.
LINES = 720


@dataclass(frozen=True)
class _Profile:
    token: str
    lines: int


def _url(access: Access, port: int, path: str) -> str:
    # "$" would be a variable of the video server.
    path = path.replace("$", "%24")
    if not path.startswith("/") or not path.isascii() or not path.isprintable() or {" ", "#"} & set(path):
        raise Unusable
    sign_in = f"{quote(access.username, safe='')}:{quote(access.password, safe='')}"
    return f"rtsp://{sign_in}@{access.address}:{port}{path}"


def _best(answer: xml.Element, channel: int) -> _Profile:
    """The channel is the order of the video sources, as in the health check. Browsers show H.264."""
    order: list[str] = []
    found: list[_Profile] = []
    for profile in answer.iterfind(".//{*}Profiles"):
        source = _text(profile, "SourceToken")
        if source and source not in order:
            order.append(source)
        video = profile.find("{*}VideoEncoderConfiguration")
        if not source or order.index(source) + 1 != channel or video is None or _text(video, "Encoding") != "H264":
            continue
        lines = _text(video, "Height")
        found.append(_Profile(profile.get("token", ""), int(lines) if lines.isdecimal() else 0))
    if not found:
        raise Unusable
    small = [row for row in found if row.lines <= LINES]
    return max(small, key=lambda row: row.lines) if small else min(found, key=lambda row: row.lines)


async def _onvif(http: httpx2.AsyncClient, access: Access, channel: int) -> str:
    onvif = Onvif(http, access)
    answer = await onvif.call(
        "/onvif/device_service",
        f'<GetServices xmlns="{_DEVICE}"><IncludeCapability>false</IncludeCapability></GetServices>',
    )
    services = {_text(row, "Namespace"): _path(_text(row, "XAddr")) for row in answer.iterfind(".//{*}Service")}
    media = services.get(_MEDIA, "")
    profile = _best(await onvif.call(media, f'<GetProfiles xmlns="{_MEDIA}"/>'), channel)
    asked = xml.Element("GetStreamUri", {"xmlns": _MEDIA})
    setup = xml.SubElement(asked, "StreamSetup")
    xml.SubElement(setup, "Stream", {"xmlns": _SCHEMA}).text = "RTP-Unicast"
    transport = xml.SubElement(setup, "Transport", {"xmlns": _SCHEMA})
    xml.SubElement(transport, "Protocol").text = "RTSP"
    xml.SubElement(asked, "ProfileToken").text = profile.token
    told = _text(await onvif.call(media, xml.tostring(asked, encoding="unicode")), "Uri")
    try:
        parts = urlsplit(told)
        port = parts.port or 554
    except ValueError:
        raise Unusable from None
    if parts.scheme != "rtsp":
        raise Unusable
    # Port and path are the recorder's word; the address is always the saved one.
    return _url(access, port, _path(told) or "/")


async def stream(http: httpx2.AsyncClient, protocol: str, access: Access, channel: int) -> str | None:
    """The address with the sign-in, or `None`: the recorder does not say, or not for this channel."""
    mark = _quiet.set(True)
    try:
        if protocol == "rtsp":
            if access.video_path is None:
                return None
            return _url(access, access.port, access.video_path.replace("{channel}", str(channel)))
        async with asyncio.timeout(WHOLE_CHECK):
            return await _onvif(http, access, channel)
    except (Refused, Unusable, httpx2.HTTPError, OSError, TimeoutError):
        return None
    finally:
        _quiet.reset(mark)
