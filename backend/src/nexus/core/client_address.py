"""The address a request really comes from, for abuse limits and the list of a person's own sessions (D81, D307).

Anybody can write anything into `X-Forwarded-For`; only the entries that our own proxies added at the end are true. So
the installation says how many proxies stand in front of the API, and exactly that entry from the end counts.
"""

from ipaddress import ip_address

from starlette.requests import HTTPConnection


def client_address(request: HTTPConnection) -> str | None:
    peer = request.client.host if request.client else None
    proxies: int = request.app.state.settings.trusted_proxies
    if proxies == 0:
        return peer
    seen = [part.strip() for line in request.headers.getlist("x-forwarded-for") for part in line.split(",")]
    if not seen:
        return peer
    try:
        return str(ip_address(seen[-min(proxies, len(seen))]))
    except ValueError:
        return peer
