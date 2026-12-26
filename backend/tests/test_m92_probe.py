"""How a recorder is asked (NEX-867, D348): official names, digest sign-in, and answers that must not be trusted."""

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime

import httpx2
import pytest

from nexus.modules.m92 import probe
from nexus.modules.m92.probe import Access, Report

ACCESS = Access("192.168.10.20", 80, "viewer-7", "only-for-this-test")
SERVICES = ("device", "media", "events", "search")
Answer = Callable[[str, str], str | httpx2.Response | None]


def envelope(body: str) -> str:
    return f'<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"><e:Body>{body}</e:Body></e:Envelope>'


def note(topic: str, source: str, state: str) -> str:
    return (
        f"<NotificationMessage><Topic> tns1:VideoSource/{topic} </Topic><Message><Message><Source>"
        f'<SimpleItem Name="Source" Value="{source}"/></Source><Data><SimpleItem Name="State" Value="{state}"/></Data>'
        "</Message></Message></NotificationMessage>"
    )


def recording(source: str, latest: datetime, status: str = "Recording") -> str:
    return (
        f"<RecordingInformation><RecordingToken>r</RecordingToken><Source><SourceId>{source}</SourceId></Source>"
        f"<LatestRecording>{latest.isoformat()}</LatestRecording><RecordingStatus>{status}</RecordingStatus>"
        "</RecordingInformation>"
    )


class Recorder:
    """A pretend ONVIF recorder with two channels; `other` may answer something else first."""

    def __init__(self, other: Answer = lambda path, body: None, ahead: int = 0) -> None:
        self.other, self.ahead = other, ahead
        self.asked: list[httpx2.Request] = []
        self.notes = [note("SignalLoss", "v1", "false"), note("GlobalSceneChange/ImagingService", "v2", "true")]
        self.notes += [note("ImageTooDark/ImagingService", "v2", "false")]
        now = datetime.now(UTC) + timedelta(seconds=ahead)
        self.recordings = [recording("p2", now - timedelta(days=3)), recording("v1", now)]

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.asked.append(request)
        body = request.content.decode()
        path = request.url.raw_path.decode()
        other = self.other(path, body)
        if isinstance(other, httpx2.Response):
            return other
        if "GetSystemDateAndTime" not in body and "Authorization" not in request.headers:
            digest = 'Digest realm="r", nonce="n1", qop="auth", algorithm=MD5'
            return httpx2.Response(401, headers={"WWW-Authenticate": digest})
        return httpx2.Response(200, text=envelope(other if other is not None else self.answer(body)))

    def answer(self, body: str) -> str:
        if "GetSystemDateAndTime" in body:
            at = datetime.now(UTC) + timedelta(seconds=self.ahead)
            return (
                f"<UTCDateTime><Time><Hour>{at.hour}</Hour><Minute>{at.minute}</Minute><Second>{at.second}</Second></Time>"
                f"<Date><Year>{at.year}</Year><Month>{at.month}</Month><Day>{at.day}</Day></Date></UTCDateTime>"
            )
        if "GetServices" in body:
            # The recorder names another host: only the path counts.
            return "".join(
                f"<Service><Namespace>http://www.onvif.org/ver10/{name}/wsdl</Namespace>"
                f"<XAddr>http://10.9.9.9:8899/onvif/{name}</XAddr></Service>"
                for name in SERVICES
            )
        if "GetProfiles" in body:
            return "".join(
                f'<Profiles token="p{n}"><VideoSourceConfiguration><SourceToken>v{n}</SourceToken>'
                "</VideoSourceConfiguration></Profiles>"
                for n in (1, 2)
            )
        if "CreatePullPointSubscription" in body:
            point = "http://10.9.9.9/Subscription?Idx=0"
            return f"<SubscriptionReference><Address>{point}</Address></SubscriptionReference>"
        if "PullMessages" in body:
            found, self.notes = self.notes, []
            return "<PullMessagesResponse>" + "".join(found) + "</PullMessagesResponse>"
        if "GetRecordingSearchResults" in body:
            listed = "".join(self.recordings)
            return f"<ResultList><SearchState>Completed</SearchState>{listed}</ResultList>"
        return "<SearchToken>s1</SearchToken>" if "FindRecordings" in body else "<Done/>"


def ask(recorder: Recorder, protocol: str = "onvif", access: Access = ACCESS) -> Report:
    async def run() -> Report:
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(recorder)) as http:
            return await probe.ask(http, protocol, access)

    return asyncio.run(run())


def test_what_a_recorder_tells(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level("DEBUG")
    recorder = Recorder(ahead=240)
    report = ask(recorder)
    assert report.health == "ok" and report.clock_offset is not None and abs(report.clock_offset - 240) <= 2
    one, two = report.channels[1], report.channels[2]
    # One sign of tampering is enough, whatever the next one says.
    assert (one.lost, one.covered, one.gap) == (False, None, False)
    assert (two.lost, two.covered, two.gap) == (None, True, True)
    assert report.reports == ["clock", "signal", "picture", "recording"]
    # Everything went to the saved address, the subscription was ended, and the password never left as it is.
    assert {(r.url.host, r.url.port or 80) for r in recorder.asked} == {("192.168.10.20", 80)}
    assert "Unsubscribe" in recorder.asked[-1].content.decode() or any(
        "Unsubscribe" in r.content.decode() and r.url.raw_path == b"/Subscription?Idx=0" for r in recorder.asked
    )
    for request in recorder.asked:
        sent = str(request.headers.raw) + request.content.decode()
        assert "only-for-this-test" not in sent and "Basic" not in sent
    assert "192.168.10.20" not in caplog.text and "viewer-7" not in caplog.text + repr(ACCESS)


def test_what_it_does_not_tell_is_not_fine() -> None:
    plain = Recorder(lambda path, body: "<None/>" if "GetServices" in body else None)
    assert ask(plain).reports == ["clock"] and ask(plain).channels == {}
    # No events, and recordings that name no camera of this recorder.
    quiet = Recorder(lambda path, body: httpx2.Response(500) if path == "/onvif/events" else None)
    quiet.recordings = [recording("somewhere-else", datetime.now(UTC)), recording("", datetime.now(UTC))]
    report = ask(quiet)
    assert report.health == "ok" and report.reports == ["clock"] and set(report.channels) == {1, 2}


def test_a_stopped_recording_is_a_gap() -> None:
    recorder = Recorder()
    recorder.recordings = [recording("v1", datetime.now(UTC), "Stopped"), recording("v2", datetime.now(UTC))]
    channels = ask(recorder).channels
    assert (channels[1].gap, channels[2].gap) == (True, False)


@pytest.mark.parametrize(
    ("answer", "health"),
    [
        (httpx2.Response(401), "sign_in_refused"),
        (httpx2.Response(400, text="<Subcode>ter:NotAuthorized</Subcode>"), "sign_in_refused"),
        (httpx2.Response(302, headers={"Location": "http://10.0.0.1/"}), "unreachable"),
        (httpx2.Response(200, text="not xml"), "unreachable"),
        (httpx2.Response(200, text='<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>'), "unreachable"),
        (httpx2.Response(200, content="<!DOCTYPE a><a/>".encode("utf-16")), "unreachable"),
        (httpx2.Response(200, content=b"<a>" + b" " * (probe.MAX_ANSWER + 1)), "unreachable"),
    ],
)
def test_answers_that_are_none(answer: httpx2.Response, health: str) -> None:
    recorder = Recorder(lambda path, body: answer if "GetServices" in body else None)
    assert ask(recorder).health == health
    assert {r.url.host for r in recorder.asked} == {"192.168.10.20"}


def test_no_other_host_through_a_path() -> None:
    def other(path: str, body: str) -> str | None:
        if "GetServices" not in body:
            return None
        return (
            "<Service><Namespace>http://www.onvif.org/ver10/media/wsdl</Namespace>"
            "<XAddr>http://192.168.10.20//10.0.0.1/x</XAddr></Service>"
        )

    recorder = Recorder(other)
    assert ask(recorder).health == "unreachable"
    assert {r.url.host for r in recorder.asked} == {"192.168.10.20"}


def test_a_silent_recorder_ends_in_time(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(probe, "WHOLE_CHECK", 0.2)

    async def run(answer: bytes | None) -> Report:
        async def serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
            assert (await reader.readuntil(b"\r\n\r\n")).startswith(b"OPTIONS rtsp://127.0.0.1:")
            if answer is None:
                await asyncio.sleep(0.6)
            else:
                writer.write(answer)
                await writer.drain()
            writer.close()

        server = await asyncio.start_server(serve, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        async with server, httpx2.AsyncClient() as http:
            return await probe.ask(http, "rtsp", Access("127.0.0.1", port, "u", "p"))

    assert asyncio.run(run(None)).health == "unreachable"
    assert asyncio.run(run(b"HTTP/1.1 400 Bad\r\n\r\n")).health == "unreachable"
    assert asyncio.run(run(b"RTSP/1.0 200 OK\r\nCSeq: 1\r\n\r\n")).reports == []
    late = format_datetime(datetime.now(UTC) - timedelta(minutes=9))
    told = asyncio.run(run(f"RTSP/1.0 401 Unauthorized\r\nDate: {late}\r\n\r\n".encode()))
    assert told.health == "ok" and told.clock_offset is not None and abs(told.clock_offset + 540) <= 2
