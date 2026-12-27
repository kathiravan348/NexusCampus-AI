"""The school's own video server (MediaMTX, D350). One view has one path there, named after the view: without the path
there is nothing to watch, and removing it stops the picture and the stream from the recorder."""

import logging
from ipaddress import AddressValueError, IPv4Address

import httpx2

from nexus.settings import Settings

log = logging.getLogger("nexus.m92")
USER = "nexus"
PREFIX = "cvg_"
#: The server waits up to 8 seconds for the first picture of the recorder.
FIRST_PICTURE = 12.0


def _inside(answer: str) -> bool:
    """Pictures are sent from private addresses only, so nobody outside the school network receives any."""
    lines = [line.split() for line in answer.splitlines() if line.startswith("a=candidate:")]
    try:
        return bool(lines) and all(IPv4Address(parts[4]).is_private for parts in lines)
    except (AddressValueError, IndexError):
        return False


def _without_addresses(offer: str) -> str:
    """The offer without the addresses of the browser. With them the video server would call a public address by itself
    and open the way through the router. Without them only a browser that reaches our private address gets a picture."""
    return "".join(f"{line}\r\n" for line in offer.splitlines() if "candidate" not in line.lower())


class VideoServer:
    def __init__(self, settings: Settings, http: httpx2.AsyncClient) -> None:
        self._api, self._webrtc = settings.video_api_url.rstrip("/"), settings.video_webrtc_url.rstrip("/")
        password = settings.video_password.get_secret_value()
        self.ready = bool(self._api and self._webrtc and password)
        self._http, self._auth = http, httpx2.BasicAuth(USER, password)

    async def paths(self) -> set[str] | None:
        """Views the server knows, or `None`: it did not answer."""
        if not self.ready:
            return None
        found: set[str] = set()
        try:
            for page in range(1000):
                answer = await self._http.get(
                    f"{self._api}/v3/config/paths/list",
                    params={"itemsPerPage": 1000, "page": page},
                    auth=self._auth,
                    timeout=3.0,
                )
                answer.raise_for_status()
                body = answer.json()
                found |= {row["name"] for row in body["items"] if row["name"].startswith(PREFIX)}
                if page + 1 >= body["pageCount"]:
                    break
        except (httpx2.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("video server does not answer: %s", type(exc).__name__)
            return None
        return found

    async def view(self, viewing_id: str, source: str, offer: str) -> str | None:
        """Opens the path and gives the browser's offer to the server; its answer, or `None`: no picture."""
        path = {
            "source": source,
            "sourceOnDemand": True,
            "sourceOnDemandStartTimeout": "8s",
            "sourceOnDemandCloseAfter": "1s",
            "rtspTransport": "tcp",
            "maxReaders": 1,
            "record": False,
        }
        try:
            added = await self._http.post(
                f"{self._api}/v3/config/paths/add/{viewing_id}", json=path, auth=self._auth, timeout=3.0
            )
            added.raise_for_status()
            answer = await self._http.post(
                f"{self._webrtc}/{viewing_id}/whep",
                content=_without_addresses(offer).encode(),
                headers={"Content-Type": "application/sdp"},
                auth=self._auth,
                timeout=FIRST_PICTURE,
            )
            answer.raise_for_status()
        except httpx2.HTTPError as exc:
            # Never the answer or the request: they can name the recorder.
            log.warning("no picture: %s", type(exc).__name__)
            return None
        return answer.text if _inside(answer.text) else None

    async def cut(self, viewing_id: str) -> None:
        """Ends the view now. If the server does not answer, the worker tries again (`watching.sweep_all`)."""
        if not self.ready:
            return
        try:
            answer = await self._http.delete(
                f"{self._api}/v3/config/paths/delete/{viewing_id}", auth=self._auth, timeout=3.0
            )
            if answer.status_code != 404:
                answer.raise_for_status()
        except httpx2.HTTPError as exc:
            log.warning("view not cut yet: %s", type(exc).__name__)
