"""App factory. Modules mount their routers under `/api/v1`."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx2
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

from nexus.core.db import dispose_engine, init_engine, ping_database
from nexus.core.errors import ApiErrorEnvelope, install_error_handling
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import install_idempotency
from nexus.core.redis import close_redis, init_redis, ping_redis
from nexus.core.telemetry import setup_telemetry
from nexus.core.timing import boot_elapsed_ms, timing_line, utf8_console
from nexus.core.vault import HttpVault
from nexus.modules.m01 import router as m01
from nexus.modules.m02 import auth, directory, me, scim, sso, writes
from nexus.modules.m02.keycloak_admin import HttpKeycloakAdmin
from nexus.modules.m02.login_state import RedisLoginStateStore
from nexus.modules.m02.oidc import OidcClient
from nexus.modules.m03 import router as m03
from nexus.modules.m04 import router as m04
from nexus.modules.m05 import router as m05
from nexus.modules.m06 import router as m06
from nexus.modules.m07 import router as m07
from nexus.modules.m08 import router as m08
from nexus.modules.m09 import router as m09
from nexus.modules.m10 import router as m10
from nexus.modules.m11 import router as m11
from nexus.modules.m11.gateway import build_gateway
from nexus.modules.m11.retrieval import HashEmbedder
from nexus.modules.m12 import public as m12_public
from nexus.modules.m12 import router as m12
from nexus.modules.m13 import router as m13
from nexus.modules.m13 import write_router as m13_writes
from nexus.modules.m14 import router as m14
from nexus.modules.m14 import write_router as m14_writes
from nexus.modules.m15 import router as m15
from nexus.modules.m16 import router as m16
from nexus.modules.m17 import router as m17
from nexus.modules.m18 import router as m18
from nexus.modules.m19 import router as m19
from nexus.modules.m20 import router as m20
from nexus.modules.m21 import router as m21
from nexus.modules.m22 import router as m22
from nexus.modules.m24 import router as m24
from nexus.modules.m28 import router as m28
from nexus.modules.m29 import router as m29
from nexus.modules.m30 import router as m30
from nexus.modules.m31 import router as m31
from nexus.modules.m32 import router as m32
from nexus.modules.m33 import router as m33
from nexus.modules.m34 import router as m34
from nexus.modules.m35 import router as m35
from nexus.modules.m36 import router as m36
from nexus.modules.m37 import router as m37
from nexus.modules.m38 import router as m38
from nexus.modules.m39 import router as m39
from nexus.modules.m40 import router as m40
from nexus.modules.m41 import router as m41
from nexus.modules.m42 import router as m42
from nexus.modules.m43 import router as m43
from nexus.modules.m44 import router as m44
from nexus.modules.m45 import public as m45_public
from nexus.modules.m45 import router as m45
from nexus.modules.m46 import router as m46
from nexus.modules.m47 import recruitment_router as m47_recruitment
from nexus.modules.m47 import router as m47
from nexus.modules.m48 import router as m48
from nexus.modules.m49 import router as m49
from nexus.modules.m50 import router as m50
from nexus.modules.m50 import write_router as m50_writes
from nexus.modules.m51 import router as m51
from nexus.modules.m51 import write_router as m51_writes
from nexus.modules.m52 import router as m52
from nexus.modules.m52 import write_router as m52_writes
from nexus.modules.m53 import router as m53
from nexus.modules.m53 import write_router as m53_writes
from nexus.modules.m54 import router as m54
from nexus.modules.m54 import write_router as m54_writes
from nexus.modules.m55 import router as m55
from nexus.modules.m55 import write_router as m55_writes
from nexus.modules.m56 import router as m56
from nexus.modules.m56 import write_router as m56_writes
from nexus.modules.m57 import router as m57
from nexus.modules.m57 import write_router as m57_writes
from nexus.modules.m58 import order_write_router as m58_order_writes
from nexus.modules.m58 import router as m58
from nexus.modules.m58 import write_router as m58_writes
from nexus.modules.m59 import router as m59
from nexus.modules.m59 import write_router as m59_writes
from nexus.modules.m60 import photo_router as m60_photos
from nexus.modules.m60 import router as m60
from nexus.modules.m60 import write_router as m60_writes
from nexus.modules.m61 import router as m61
from nexus.modules.m61 import write_router as m61_writes
from nexus.modules.m62 import router as m62
from nexus.modules.m62 import write_router as m62_writes
from nexus.modules.m63 import router as m63
from nexus.modules.m63 import write_router as m63_writes
from nexus.modules.m64 import router as m64
from nexus.modules.m64 import write_router as m64_writes
from nexus.modules.m65 import router as m65
from nexus.modules.m65 import write_router as m65_writes
from nexus.modules.m66 import router as m66
from nexus.modules.m66 import write_router as m66_writes
from nexus.modules.m67 import router as m67
from nexus.modules.m67 import write_router as m67_writes
from nexus.modules.m68 import router as m68
from nexus.modules.m68 import write_router as m68_writes
from nexus.modules.m69 import router as m69
from nexus.modules.m69 import write_router as m69_writes
from nexus.modules.m70 import router as m70
from nexus.modules.m70 import write_router as m70_writes
from nexus.modules.m71 import router as m71
from nexus.modules.m71 import write_router as m71_writes
from nexus.modules.m72 import router as m72
from nexus.modules.m72 import write_router as m72_writes
from nexus.modules.m73 import router as m73
from nexus.modules.m73 import write_router as m73_writes
from nexus.modules.m74 import dashboard_writes as m74_dashboards
from nexus.modules.m74 import router as m74
from nexus.modules.m74 import runs as m74_runs
from nexus.modules.m74 import write_router as m74_writes
from nexus.modules.m75 import hub_writes as m75_hub
from nexus.modules.m75 import lti_launch as m75_lti_launch
from nexus.modules.m75 import lti_services as m75_lti_services
from nexus.modules.m75 import lti_token as m75_lti_token
from nexus.modules.m75 import oneroster as m75_oneroster
from nexus.modules.m75 import router as m75
from nexus.modules.m75 import token_router as m75_tokens
from nexus.modules.m75 import write_router as m75_writes
from nexus.modules.m76 import router as m76
from nexus.modules.m76 import runtime as m76_runtime
from nexus.modules.m76 import write_router as m76_writes
from nexus.modules.m77 import links as m77_links
from nexus.modules.m77 import router as m77
from nexus.modules.m77 import write_router as m77_writes
from nexus.modules.m78 import public as m78_public
from nexus.modules.m78 import router as m78
from nexus.modules.m78 import write_router as m78_writes
from nexus.modules.m79 import hub as m79_hub
from nexus.modules.m79 import router as m79
from nexus.modules.m79 import write_router as m79_writes
from nexus.modules.m80 import gateway as m80_gateway
from nexus.modules.m80 import router as m80
from nexus.modules.m80 import write_router as m80_writes
from nexus.modules.m81 import router as m81
from nexus.modules.m81 import write_router as m81_writes
from nexus.modules.m82 import router as m82
from nexus.modules.m83 import access as m83_access
from nexus.modules.m83 import broker_stub
from nexus.modules.m83 import keys as m83_keys
from nexus.modules.m83.grant_auth import GrantSigner
from nexus.modules.m84 import router as m84
from nexus.modules.m85 import router as m85
from nexus.modules.m85 import write_router as m85_writes
from nexus.modules.m86 import router as m86
from nexus.modules.m87 import router as m87
from nexus.modules.m87 import write_router as m87_writes
from nexus.modules.m88 import router as m88
from nexus.modules.m88 import write_router as m88_writes
from nexus.modules.m89 import router as m89
from nexus.modules.m89 import write_router as m89_writes
from nexus.modules.m90 import router as m90
from nexus.modules.m90 import write_router as m90_writes
from nexus.modules.m91 import router as m91
from nexus.modules.m92 import incidents as m92_incidents
from nexus.modules.m92 import router as m92
from nexus.modules.m92 import viewers as m92_viewers
from nexus.modules.m92 import viewings as m92_viewings
from nexus.modules.m92.video import VideoServer
from nexus.settings import Settings, get_settings

log = logging.getLogger("nexus")


class Health(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str


class Readiness(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str
    database: bool
    redis: bool


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        init_engine(cfg)
        redis = init_redis(cfg)
        http = httpx2.AsyncClient(timeout=10.0)
        # Tests may install their own OIDC client / state store before startup.
        if not hasattr(app.state, "oidc"):
            app.state.oidc = OidcClient(cfg, http)
        if not hasattr(app.state, "vault"):
            app.state.vault = HttpVault(cfg, http)
        app.state.field_cipher = FieldCipher(app.state.vault)
        # Inside the installation: never through a proxy.
        inside = httpx2.AsyncClient(timeout=10.0, trust_env=False)
        if not hasattr(app.state, "video"):
            app.state.video = VideoServer(cfg, inside)
        # AI gateway (NEX-058): tests may install their own fake before startup.
        if not hasattr(app.state, "ai_gateway"):
            app.state.ai_gateway = build_gateway(cfg)
        if not hasattr(app.state, "ai_embedder"):
            app.state.ai_embedder = HashEmbedder()
        if not hasattr(app.state, "keycloak_admin"):
            app.state.keycloak_admin = HttpKeycloakAdmin(cfg, http)
        if not hasattr(app.state, "login_states"):
            app.state.login_states = RedisLoginStateStore(redis)
        elapsed = boot_elapsed_ms()
        if elapsed is not None:
            utf8_console()  # uvicorn's reload child has its own console streams
            print(timing_line("backend:start", "backend:start", elapsed), flush=True)
        yield
        await http.aclose()
        await inside.aclose()
        await close_redis()
        await dispose_engine()

    app = FastAPI(
        title="NexusCampus API",
        version="1",
        lifespan=lifespan,
        responses={"default": {"model": ApiErrorEnvelope}},
    )
    app.state.settings = cfg
    app.state.grant_signer = GrantSigner.from_settings(cfg)
    install_error_handling(app)
    install_idempotency(app)
    app.add_middleware(m41.WriteIdempotency)
    app.add_middleware(m42.RegistrarIdempotency)
    app.add_middleware(m44.SurveyIdempotency)
    setup_telemetry(app, cfg)
    app.include_router(auth.router)
    app.include_router(me.router)
    app.include_router(m01.router)
    app.include_router(directory.router)
    app.include_router(writes.router)
    app.include_router(sso.router)
    app.include_router(scim.router)
    scim.install_scim_errors(app)
    app.include_router(m03.router)
    app.include_router(m04.router)
    app.include_router(m05.router)
    app.include_router(m06.router)
    app.include_router(m07.router)
    app.include_router(m08.router)
    app.include_router(m10.router)
    app.include_router(m11.router)
    app.include_router(m12.router)
    app.include_router(m09.router)
    app.include_router(m16.router)
    app.include_router(m17.router)
    app.include_router(m18.router)
    app.include_router(m19.router)
    app.include_router(m20.router)
    app.include_router(m21.router)
    app.include_router(m22.router)
    app.include_router(m24.router)
    app.include_router(m28.router)
    app.include_router(m29.router)
    app.include_router(m30.router)
    app.include_router(m31.router)
    app.include_router(m32.router)
    app.include_router(m33.router)
    app.include_router(m34.router)
    app.include_router(m35.router)
    app.include_router(m36.router)
    app.include_router(m37.router)
    app.include_router(m38.router)
    app.include_router(m39.router)
    app.include_router(m40.router)
    app.include_router(m41.router)
    app.include_router(m42.router)
    app.include_router(m43.router)
    app.include_router(m44.router)
    app.include_router(m45.router)
    app.include_router(m45_public.router)
    app.include_router(m46.router)
    app.include_router(m47.router)
    app.include_router(m47_recruitment.router)
    app.include_router(m48.router)
    app.include_router(m49.router)
    app.include_router(m50.router)
    app.include_router(m50_writes.router)
    app.include_router(m51.router)
    app.include_router(m51_writes.router)
    app.include_router(m52.router)
    app.include_router(m52_writes.router)
    app.include_router(m53.router)
    app.include_router(m53_writes.router)
    app.include_router(m54.router)
    app.include_router(m54_writes.router)
    app.include_router(m55.router)
    app.include_router(m55_writes.router)
    app.include_router(m64.router)
    app.include_router(m64_writes.router)
    app.include_router(m65.router)
    app.include_router(m65_writes.router)
    app.include_router(m66.router)
    app.include_router(m66_writes.router)
    app.include_router(m67.router)
    app.include_router(m67_writes.router)
    app.include_router(m68.router)
    app.include_router(m68_writes.router)
    app.include_router(m69.router)
    app.include_router(m69_writes.router)
    app.include_router(m70.router)
    app.include_router(m70_writes.router)
    app.include_router(m73.router)
    app.include_router(m73_writes.router)
    app.include_router(m74.router)
    app.include_router(m74_writes.router)
    app.include_router(m74_dashboards.router)
    app.include_router(m74_runs.router)
    app.include_router(m82.router)
    app.include_router(m75_tokens.router)
    app.include_router(m75_oneroster.router)
    app.include_router(m75_lti_launch.router)
    app.include_router(m75_lti_token.router)
    app.include_router(m75_lti_services.router)
    app.include_router(m75.router)
    app.include_router(m75_writes.router)
    app.include_router(m75_hub.router)
    app.include_router(m76.router)
    app.include_router(m76_writes.router)
    app.include_router(m76_runtime.router)
    app.include_router(m78.router)
    app.include_router(m78_writes.router)
    app.include_router(m78_public.router)
    app.include_router(m77.router)
    app.include_router(m77_links.router)
    app.include_router(m77_writes.router)
    app.include_router(m79.router)
    app.include_router(m79_writes.router)
    app.include_router(m79_hub.router)
    app.include_router(m80.router)
    app.include_router(m80_writes.router)
    app.include_router(m80_gateway.router)
    app.include_router(m92.router)
    app.include_router(m92_viewers.router)
    app.include_router(m92_viewings.router)
    app.include_router(m92_incidents.router)
    app.include_router(m81.router)
    app.include_router(m81_writes.router)
    app.include_router(m56.router)
    app.include_router(m56_writes.router)
    app.include_router(m57.router)
    app.include_router(m57_writes.router)
    app.include_router(m58.router)
    app.include_router(m58_writes.router)
    app.include_router(m58_order_writes.router)
    app.include_router(m59.router)
    app.include_router(m59_writes.router)
    app.include_router(m60.router)
    app.include_router(m60_writes.router)
    app.include_router(m60_photos.router)
    app.include_router(m61.router)
    app.include_router(m61_writes.router)
    app.include_router(m62.router)
    app.include_router(m62_writes.router)
    app.include_router(m85.router)
    app.include_router(m85_writes.router)
    app.include_router(m63.router)
    app.include_router(m63_writes.router)
    app.include_router(m71.router)
    app.include_router(m71_writes.router)
    app.include_router(m72.router)
    app.include_router(m72_writes.router)
    app.include_router(m87.router)
    app.include_router(m87_writes.router)
    app.include_router(m88.router)
    app.include_router(m88_writes.router)
    app.include_router(m89.router)
    app.include_router(m89_writes.router)
    app.include_router(m90.router)
    app.include_router(m90_writes.router)
    app.include_router(m91.router)
    app.include_router(m86.router)
    app.include_router(m12_public.router)
    app.include_router(m13.router)
    app.include_router(m13_writes.router)
    app.include_router(m14.router)
    app.include_router(m14_writes.router)
    app.include_router(m15.router)
    app.include_router(m83_keys.router)
    app.include_router(m83_access.router)
    app.include_router(m84.router)
    if cfg.environment != "prod":
        app.include_router(broker_stub.router)

    @app.get("/healthz", response_model=Health, tags=["ops"])
    async def healthz() -> Health:
        """Liveness: the process answers."""
        return Health(status="ok")

    @app.get("/readyz", response_model=Readiness, tags=["ops"], responses={503: {"model": Readiness}})
    async def readyz() -> JSONResponse:
        """Readiness: PostgreSQL and Redis both answer; 503 otherwise."""
        db, cache = await ping_database(), await ping_redis()
        ready = db and cache
        body = Readiness(status="ready" if ready else "not_ready", database=db, redis=cache)
        return JSONResponse(status_code=200 if ready else 503, content=body.model_dump())

    return app
