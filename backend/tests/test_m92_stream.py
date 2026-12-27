"""Where a live stream is, and the link to the video server (NEX-869, D350)."""

import asyncio
import json
import logging
from collections.abc import Callable, Coroutine
from typing import Any

import httpx2
import pytest
from pydantic import SecretStr, ValidationError

from nexus.modules.m92.probe import Access
from nexus.modules.m92.schemas import AccessIn
from nexus.modules.m92.stream import stream
from nexus.modules.m92.video import VideoServer
from nexus.settings import Settings
from tests.test_m92_probe import Recorder

ACCESS = Access("192.168.10.20", 80, "view er", "p@ss/$word")
SIGN_IN = "view%20er:p%40ss%2F%24word"
OFFER = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n"
#: As a browser outside the school could send it.
TOLD = OFFER + "a=candidate:1 1 udp 2113937151 203.0.113.9 50000 typ host\r\na=end-of-candidates\r\n"


def profile(token: str, source: str, encoding: str, height: int) -> str:
    return (
        f'<Profiles token="{token}"><VideoSourceConfiguration><SourceToken>{source}</SourceToken>'
        f"</VideoSourceConfiguration><VideoEncoderConfiguration><Encoding>{encoding}</Encoding>"
        f"<Resolution><Width>1</Width><Height>{height}</Height></Resolution></VideoEncoderConfiguration></Profiles>"
    )


PROFILES = (
    profile("a-big", "v1", "H264", 2160),
    profile("a-small", "v1", "H264", 480),
    profile("a&amp;mid", "v1", "H264", 720),
    profile("b-big", "v2", "H264", 1080),
    profile("b-huge", "v2", "H264", 2160),
    profile("c-jpeg", "v3", "JPEG", 480),
)


def ask(channel: int, uri: str = "rtsp://10.9.9.9:8554/Live/$1?ch=1&sub=2", access: Access = ACCESS) -> Any:
    def other(path: str, body: str) -> str | None:
        if "GetProfiles" in body:
            return "".join(PROFILES)
        if "GetStreamUri" in body:
            return f"<MediaUri><Uri>{uri.replace('&', '&amp;')}</Uri></MediaUri>"
        return None

    recorder = Recorder(other)

    async def work() -> str | None:
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(recorder)) as http:
            return await stream(http, "onvif", access, channel)

    return asyncio.run(work()), recorder.asked


@pytest.mark.parametrize(("channel", "token"), [(1, "a&amp;mid"), (2, "b-big")])
def test_the_stream_of_a_channel(channel: int, token: str) -> None:
    url, asked = ask(channel)
    # The recorder names another host: the saved address stays. "$" would be a variable of the video server.
    assert url == f"rtsp://{SIGN_IN}@192.168.10.20:8554/Live/%241?ch=1&sub=2"
    assert f">{token}<" in asked[-1].content.decode()
    assert {request.url.host for request in asked} == {"192.168.10.20"}


@pytest.mark.parametrize("uri", ["http://10.9.9.9/x", "rtsp://h:99999/x", "rtsp://h/a b", "rtsp://h/ü", ""])
def test_an_answer_that_is_no_stream(uri: str) -> None:
    assert ask(1, uri)[0] is None


def test_no_stream_for_other_channels_or_formats() -> None:
    assert ask(3)[0] is None
    assert ask(4)[0] is None


def test_a_recorder_with_rtsp_only() -> None:
    async def work(access: Access, channel: int) -> str | None:
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(lambda _: httpx2.Response(500))) as http:
            return await stream(http, "rtsp", access, channel)

    named = Access("192.168.10.20", 554, "v", "p", "/Streaming/{channel}02?x=1")
    assert asyncio.run(work(named, 7)) == "rtsp://v:p@192.168.10.20:554/Streaming/702?x=1"
    assert asyncio.run(work(ACCESS, 7)) is None
    sign_in = {"address": "192.168.10.20", "port": 554, "username": "v", "password": "p"}
    assert AccessIn.model_validate({**sign_in, "videoPath": "/a/{channel}"}).video_path == "/a/{channel}"
    for wrong in ("a", "", "/a b", "/a#b", "/a\n", "/ü", "/" + "a" * 200):
        with pytest.raises(ValidationError):
            AccessIn.model_validate({**sign_in, "videoPath": wrong})


class Mtx:
    """A pretend MediaMTX."""

    def __init__(self, candidate: str = "192.168.10.5", broken: str = "") -> None:
        self.asked: list[httpx2.Request] = []
        self.candidate, self.broken = candidate, broken

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.asked.append(request)
        path = request.url.path
        if self.broken and self.broken in path:
            return httpx2.Response(400, json={"error": "rtsp://user:secret-of-recorder@192.168.10.20"})
        if path.endswith("/list"):
            page = int(request.url.params["page"])
            names = [["cvg_a", "other"], ["cvg_b"]][page]
            return httpx2.Response(200, json={"pageCount": 2, "items": [{"name": name} for name in names]})
        if path.endswith("/whep"):
            candidate = f"a=candidate:1 1 udp 2130706431 {self.candidate} 8189 typ host"
            return httpx2.Response(201, text=f"v=0\r\n{candidate}\r\n")
        return httpx2.Response(200, json={"status": "ok"})


def server(mtx: Mtx, use: Callable[[VideoServer], Coroutine[Any, Any, Any]], *, signed: bool = True) -> Any:
    settings = Settings(
        environment="test",
        video_api_url="http://video:9997/",
        video_webrtc_url="http://video:8889",
        video_password=SecretStr("only-here" if signed else ""),
    )

    async def work() -> Any:
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(mtx)) as http:
            return await use(VideoServer(settings, http))

    return asyncio.run(work())


def test_one_view_has_one_path() -> None:
    mtx = Mtx()
    answer = server(mtx, lambda video: video.view("cvg_1", "rtsp://v:p@192.168.10.20/1", TOLD))
    assert answer.startswith("v=0")
    add, whep = mtx.asked
    assert (add.method, str(add.url)) == ("POST", "http://video:9997/v3/config/paths/add/cvg_1")
    sent = json.loads(add.content)
    assert sent["maxReaders"] == 1 and sent["record"] is False and sent["sourceOnDemand"] is True
    assert str(whep.url) == "http://video:8889/cvg_1/whep" and whep.content.decode() == OFFER
    assert all(request.headers["Authorization"].startswith("Basic ") for request in mtx.asked)
    assert server(Mtx(), lambda video: video.paths()) == {"cvg_a", "cvg_b"}


@pytest.mark.parametrize("candidate", ["8.8.8.8", "video.example.com", "2001:db8::1"])
def test_pictures_never_leave_for_a_public_address(candidate: str) -> None:
    assert server(Mtx(candidate), lambda video: video.view("cvg_1", "rtsp://x", OFFER)) is None


def test_a_server_that_fails(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    for broken in ("add", "whep"):
        source = "rtsp://u:secret-of-recorder@h"
        assert server(Mtx(broken=broken), lambda video: video.view("cvg_1", source, OFFER)) is None  # noqa: B023
    assert server(Mtx(broken="list"), lambda video: video.paths()) is None
    server(Mtx(broken="delete"), lambda video: video.cut("cvg_1"))
    assert "secret-of-recorder" not in caplog.text and "192.168.10.20" not in caplog.text
    # Without a password there is no video server.
    off = Mtx()
    assert server(off, lambda video: video.paths(), signed=False) is None
    server(off, lambda video: video.cut("cvg_1"), signed=False)
    assert off.asked == []
