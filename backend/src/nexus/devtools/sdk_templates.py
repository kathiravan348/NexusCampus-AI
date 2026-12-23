"""The hand-written part of the generated clients: sign-in, one token until shortly before it ends, errors."""

TYPESCRIPT_CLIENT = """/** Runs on a server only: the secret must never reach a browser or an app. */
export interface ClientOptions {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
}

export class NexusCampusError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Seconds to wait, when the limit of calls was reached. */
    readonly retryAfter: number | null,
  ) {
    super(`NexusCampus answered ${status} (${code})`);
  }
}

export class Transport {
  private token: { value: string; until: number } | null = null;

  constructor(private readonly options: ClientOptions) {
    if (!/^https:\\/\\/|^http:\\/\\/localhost([:/]|$)/.test(options.baseUrl)) throw new Error("baseUrl must use https");
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    const call = this.options.fetch ?? fetch;
    const response = await call(this.options.baseUrl.replace(/\\/+$/, "") + path, { ...init, redirect: "error" });
    if (response.ok) return response;
    const body = (await response.json().catch(() => null)) as { error?: string | { code?: string } } | null;
    const code = typeof body?.error === "string" ? body.error : body?.error?.code;
    const wait = Number(response.headers.get("Retry-After"));
    throw new NexusCampusError(response.status, code ?? "unknown", wait > 0 ? wait : null);
  }

  private async bearer(): Promise<string> {
    if (this.token && Date.now() < this.token.until) return this.token.value;
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.options.clientId,
      client_secret: this.options.clientSecret,
    });
    const response = await this.send("/api/v1/oauth/token", { method: "POST", body });
    const answer = (await response.json()) as { access_token: string; expires_in: number };
    this.token = { value: answer.access_token, until: Date.now() + (answer.expires_in - 60) * 1000 };
    return answer.access_token;
  }

  private async get(path: string, query: Record<string, unknown>): Promise<Response> {
    const sent = Object.entries(query).filter(([, value]) => value !== undefined && value !== null);
    const search = new URLSearchParams(sent.map(([key, value]) => [key, String(value)])).toString();
    const token = await this.bearer();
    return this.send(path + (search ? `?${search}` : ""), { headers: { Authorization: `Bearer ${token}` } });
  }

  protected async read<T>(path: string, query: Record<string, unknown> = {}): Promise<T> {
    return (await (await this.get(path, query)).json()) as T;
  }

  protected async file(path: string, query: Record<string, unknown> = {}): Promise<Blob> {
    return (await this.get(path, query)).blob();
  }
}
"""

PYTHON_CLIENT = '''import json
import time
from typing import Any, Literal, NotRequired, TypedDict
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NexusCampusError(Exception):
    """`retry_after`: seconds to wait, when the limit of calls was reached."""

    def __init__(self, status: int, code: str, retry_after: int | None) -> None:
        super().__init__(f"NexusCampus answered {status} ({code})")
        self.status, self.code, self.retry_after = status, code, retry_after


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None  # a token never follows to another address


class Transport:
    """Runs on a server only: the secret must never reach a browser or an app."""

    def __init__(self, base_url: str, client_id: str, client_secret: str, timeout: float = 30) -> None:
        parts = urlsplit(base_url)
        if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname == "localhost"):
            raise ValueError("base_url must use https")
        self._base, self._id, self._secret, self._timeout = base_url.rstrip("/"), client_id, client_secret, timeout
        self._token, self._until = "", 0.0
        self._open = build_opener(_NoRedirect).open

    def _send(self, path: str, body: bytes | None = None, token: str = "") -> bytes:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            with self._open(Request(self._base + path, body, headers), timeout=self._timeout) as response:
                data: bytes = response.read()
                return data
        except HTTPError as exc:
            try:
                error = json.loads(exc.read())["error"]
                code = error if isinstance(error, str) else error["code"]
            except (ValueError, KeyError, TypeError):
                code = "unknown"
            wait = exc.headers.get("Retry-After", "")
            raise NexusCampusError(exc.code, code, int(wait) if wait.isdigit() else None) from None

    def _bearer(self) -> str:
        if time.monotonic() >= self._until:
            form = {"grant_type": "client_credentials", "client_id": self._id, "client_secret": self._secret}
            answer = json.loads(self._send("/api/v1/oauth/token", urlencode(form).encode()))
            self._token, self._until = answer["access_token"], time.monotonic() + answer["expires_in"] - 60
        return self._token

    def file(self, path: str, query: dict[str, Any] | None = None) -> bytes:
        sent = {
            key: str(value).lower() if isinstance(value, bool) else value
            for key, value in (query or {}).items()
            if value is not None
        }
        return self._send(path + (f"?{urlencode(sent)}" if sent else ""), token=self._bearer())

    def read(self, path: str, query: dict[str, Any] | None = None) -> Any:
        return json.loads(self.file(path, query))

'''
