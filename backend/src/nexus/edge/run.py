"""`nexus-edge`: the campus server's own command (D301).

`join` shows a joining code from the "Campus servers" screen to the main server; a second person then lets it in.
`run` serves the campus. `status` tells what waits, without any name.
"""

import argparse
import asyncio
import os
import secrets
import sys
from importlib.metadata import version
from pathlib import Path
from urllib.parse import urlsplit

import httpx2
import uvicorn

from nexus.edge.link import HUB, Link
from nexus.edge.proxy import make_app
from nexus.edge.store import Store, read_key


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="nexus-edge", description="Campus server of NexusCampus")
    parser.add_argument("--data", type=Path, default=Path(os.environ.get("NEXUS_EDGE_DATA", "/edge/data")))
    parser.add_argument(
        "--key-file", type=Path, default=Path(os.environ.get("NEXUS_EDGE_KEY_FILE", "/edge/key/edge.key"))
    )
    steps = parser.add_subparsers(dest="step", required=True)
    join = steps.add_parser("join")
    join.add_argument("--hub", required=True, help="address of the main server that stays the same on the campus")
    join.add_argument("--code", help="asked for when left out, so it does not stay in the shell's history")
    run = steps.add_parser("run")
    run.add_argument("--host", default="0.0.0.0")  # noqa: S104  # it serves the campus network
    run.add_argument("--port", type=int, default=8443)
    run.add_argument("--cert", type=Path, default=os.environ.get("NEXUS_EDGE_CERT"))
    run.add_argument("--cert-key", type=Path, default=os.environ.get("NEXUS_EDGE_CERT_KEY"))
    steps.add_parser("status")
    return parser


def _version() -> str:
    from nexus.settings import Settings

    return str(Settings.model_fields["app_version"].default) or version("nexus-backend")


def hub_address(value: str) -> str:
    parts = urlsplit(value)
    if parts.scheme != "https" or not parts.hostname or parts.path not in ("", "/") or parts.query:
        raise ValueError("the address must be https:// and a name, without a path")
    return f"https://{parts.netloc}"


async def join(store: Store, http: httpx2.AsyncClient, code: str) -> None:
    if store.fact("secret") is not None:
        raise ValueError("this server has already shown a code; delete its data folder to start again")
    secret = secrets.token_urlsafe(48)
    answer = await http.post(f"{HUB}/join", json={"code": code.strip().upper(), "secret": secret})
    if answer.status_code != 201:
        raise ValueError("the main server does not accept this code: it was used, ended or typed wrongly")
    store.set_fact("secret", secret)


def client(hub: str) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(base_url=hub, timeout=httpx2.Timeout(30, connect=3))


async def _join(store: Store, hub: str, code: str) -> None:
    async with client(hub) as http:
        await join(store, http, code)
    store.set_fact("hub", hub)


def main() -> None:
    args = _parser().parse_args()
    args.key_file.parent.mkdir(parents=True, exist_ok=True)
    store = Store(args.data, read_key(args.key_file))
    try:
        if args.step == "join":
            asyncio.run(_join(store, hub_address(args.hub), args.code or input("Joining code: ")))
            print("The code was accepted. Someone else must now let this server in.")
        elif args.step == "status":
            waiting, since = store.count()
            print(f"waiting: {waiting}, since: {since or '-'}, last sync: {store.fact('synced') or '-'}")
        else:
            _run(store, args)
    except ValueError as error:
        sys.exit(str(error))
    finally:
        store.close()


def _run(store: Store, args: argparse.Namespace) -> None:
    hub = store.fact("hub")
    if hub is None:
        raise ValueError("this server has not joined yet: nexus-edge join")
    if (args.cert is None) != (args.cert_key is None):
        raise ValueError("--cert and --cert-key belong together")
    app = make_app(Link(store, client(hub), args.data, _version()))
    # No access log: addresses hold search words.
    uvicorn.run(app, host=args.host, port=args.port, access_log=False, server_header=False,
                ssl_certfile=args.cert, ssl_keyfile=args.cert_key)  # fmt: skip


if __name__ == "__main__":
    main()
