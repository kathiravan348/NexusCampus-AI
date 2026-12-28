## Nexus Control — mock API (Stage 2 prototype, NEX-070, D50)

**Mock only until the Stage 2 build step** (the control backend has its own database and staff SSO, D21). MSW serves
`/control/api/v1/*` for `apps/control`. The caller is the header `X-Nexus-Staff` (a staff id; unknown, inactive or
not MFA-enrolled → `401 unauthorized`); `X-Nexus-Scenario` works as above. Each route needs one `ctl.<area>.<action>`
permission from the staff member's roles (`403 forbidden` otherwise). **Partner users** see only rows of the
accounts their partner manages (others → `404 not_found`). Everything is metadata only (V-7).

| Method | Path | Permission | Filters (`?field=value`) |
|---|---|---|---|
| GET | `/me` | — | → `StaffSession` |
| GET | `/accounts`, `/accounts/:id` | `ctl.account.read` | stage, deliveryModel, partnerId, region |
| GET | `/contacts`, `/notes` | `ctl.account.read` | accountId (+ kind) |
| GET | `/opportunities[/:id]`, `/contracts[/:id]` | `ctl.account.read` | accountId, stage / kind, status |
| GET | `/catalogue[/:id]`, `/quotes[/:id]` | `ctl.quote.read` | kind / accountId, status |
| GET | `/subscriptions[/:id]`, `/invoices[/:id]` | `ctl.billing.read` | accountId, status |
| GET | `/payments`, `/credit-notes`, `/dunning[/:accountId]` | `ctl.billing.read` | invoiceId, status / stage |
| GET | `/usage` | `ctl.usage.read` | accountId, metric, tenantId, deploymentId, month (`latest` or `YYYY-MM`) |
| GET | `/partners[/:id]`, `/commissions` | `ctl.partner.read` | partnerId, status |
| GET | `/deals` | `ctl.deal.read` | partnerId, accountId, status |
| GET | `/provisioning-jobs[/:id]`, `/offboarding-jobs[/:id]`, `/shred-certificates[/:id]` | `ctl.provisioning.read` | status, accountId, tenantId |
| GET | `/licences[/:id]` | `ctl.licence.read` | accountId, state, edition |
| GET | `/deployments[/:id]`, `/health-signals[/:deploymentId]` | `ctl.fleet.read` | kind, region, accountId, health, channel |
| GET | `/releases[/:id]`, `/rollouts` | `ctl.release.read` | channel, status / releaseId |
| GET | `/extensions[/:id]`, `/extension-compatibility` | `ctl.extension.read` | accountId / extensionId, releaseVersion, result |
| GET | `/sandboxes[/:id]` | `ctl.sandbox.read` | kind, status, accountId |
| GET | `/portability-jobs[/:id]` | `ctl.portability.read` | accountId, status, direction |
| GET | `/tickets[/:id]`, `/ticket-replies`, `/sla-policies[/:slaTier]`, `/kb-articles[/:id]` | `ctl.ticket.read` | accountId, status, priority, assigneeStaffId / ticketId / locale |
| GET | `/broker-requests[/:id]`, `/broker-sessions`, `/break-glass-cases[/:id]` | `ctl.broker.read` | accountId, status, ticketId / requestId |
| GET | `/staff[/:id]` | `ctl.staff.read` | — |
| GET | `/staff-directory` | any signed-in staff | — (id + display name only, NEX-072) |
| POST | `/notes` | `ctl.account.manage` | body `{ accountId, body }` (1–2000 chars) → `201 AccountNote`; unknown or not-visible account → `404`; bad body → `400 invalid_request` (NEX-072) |
| GET | `/sub-processors`, `/certifications`, `/incidents[/:id]`, `/dpas` | `ctl.trust.read` | status, severity / accountId |
| GET | `/public-trust/status`, `/public-trust/incidents`, `/public-trust/certificates` | `ctl.trust.read` | mock only (NEX-765) |
| PATCH | `/public-trust/components/:code` | `ctl.trust.manage` | `status`; the overall state is worked out |
| POST | `/public-trust/incidents`, `/public-trust/incidents/:id/updates` | `ctl.trust.manage` | 409 once resolved |
| POST, PATCH | `/public-trust/certificates[/:id]` | `ctl.trust.manage` | the report file is never named |
| GET | `/projects[/:id]` | `ctl.project.read` | accountId, status, kind |
| GET | `/metrics[/:month]`, `/account-health[/:accountId]` | `ctl.analytics.read` | churnRisk |

| POST | `/quotes/:id/send` | `ctl.quote.manage` | body `{ checkedByHuman? }`; only `draft` (else `409 conflict`); an AI-drafted quote without `checkedByHuman: true` → `400 invalid_request`; partners only their accounts (`404`) (NEX-073) |

| POST | `/invoices/:id/record-transfer` | `ctl.billing.manage` | body `{ reference }` (3–64 chars, our statement reference); only `open` / `overdue` (else `409`); → `{ invoice, payment }`: invoice paid, `manual` payment added; with the last overdue invoice dunning clears and a past-due subscription becomes active, else `overdueMinor` falls to what is still owed (NEX-074, NEX-927) |

| POST | `/provisioning-jobs` | `ctl.provisioning.manage` | body `ProvisioningRequest` (account visible and not self-hosted, else `404` / `409`) → `201` job, all steps `pending` (NEX-075) |
| POST | `/provisioning-jobs/:id/advance` | `ctl.provisioning.manage` | demo: completes the next step; `create_tenant` assigns a tenant id and adds it to the account; finished job → `409` (NEX-075) |

| GET | `/licence-files/:licenceId` | `ctl.licence.issue` | the signed licence file (`nexus-licence/1`, mock signature) for offline activation; no internal fields (NEX-076) |
| POST | `/licences/:id/renew` | `ctl.licence.issue` | term: expiry + support end +1 year; perpetual: support end +1 year; new fingerprint; revoked → `409` (NEX-076) |

| POST | `/releases/:id/publish` | `ctl.release.manage` | body `{ notesReviewed? }`; draft only (`409`); AI-drafted notes without `notesReviewed: true` → `400`; signs and publishes (NEX-078) |
| POST | `/rollouts/:id/start` | `ctl.release.manage` | pending ring of a published release whose earlier rings are done (else `409`); marks it done and moves its deployments to the release version (NEX-078) |

| POST | `/tickets/:id/replies` | `ctl.ticket.reply` | body `{ body (1–5000), internal }` → `201 TicketReply`; closed ticket → `409`; assigns an unassigned ticket to the replier; a public reply sets `waiting_customer`, an internal note opens a new ticket (NEX-080) |

| POST | `/broker-requests` | `ctl.broker.request` | body `{ accountId, tenantId, ticketId, reason, modules, mode, durationHours (1–72) }`; M83 in scope or bad body → `400`; tenant not of a visible account → `404`; creates the Control row and the institution's M83 `AccessRequest`, both `pending`. Reads (`GET /broker-requests`) show the decision the institution made in M83 (NEX-081) |

Write routes are added by each Control screen task (NEX-072+).

## Nexus Control — real backend (Stage 2 build, NEX-097, NEX-100, NEX-101)

Base `/control/api/v1` on the control backend (`nexus-control-dev`, port 8100; the Control app reaches it through
`pnpm --dir frontend dev:control:real`). Same shapes, filters and page envelope as the mock above. Every route needs a
staff session: the `nexus_control_session` cookie from staff sign-in (password + one-time code), or — in `dev` and
`test` only — the `X-Nexus-Staff` header. Missing session → `401`; missing permission → `403`. Partner users only
see rows of the accounts their partner manages (others → `404`).

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/health`, `/ready` | — | `ready` checks the control database (`503` when down) |
| GET | `/auth/login?returnTo=/…` | — | redirects to the `nexus-staff` realm with PKCE and `acr_values=mfa` |
| GET | `/auth/callback` | — | refuses `acr` ≠ `mfa`, unverified email, unknown / inactive staff; sets the HttpOnly session cookie (path `/control`, 60 min) |
| POST | `/auth/logout` | — | revokes the session; `{ redirect }` = the sign-in service's sign-out address |
| GET | `/me` | signed in | `StaffSession` |
| GET | `/accounts`, `/accounts/:id` | `ctl.account.read` | filters `stage`, `deliveryModel`, `partnerId`, `region` |
| GET | `/contacts` | `ctl.account.read` | filters `accountId`, `kind` |
| GET | `/opportunities`, `/opportunities/:id` | `ctl.account.read` | filters `accountId`, `stage` |
| GET | `/contracts`, `/contracts/:id` | `ctl.account.read` | filters `accountId`, `kind`, `status` |
| GET | `/notes` | `ctl.account.read` | filter `accountId`; newest first |
| POST | `/notes` | `ctl.account.manage` | body `{ accountId, body (1–2000, trimmed) }` → `201 AccountNote`; account not visible → `404` |
| GET | `/staff-directory` | signed in | `{ id, displayName }` of every staff member |
| GET | `/partners` | `ctl.partner.read` | partner names for the Accounts page |
| GET | `/catalogue`, `/catalogue/:id` | `ctl.quote.read` | filter `kind` (NEX-102) |
| GET | `/quotes`, `/quotes/:id` | `ctl.quote.read` | filters `accountId`, `status` |
| POST | `/quotes/:id/send` | `ctl.quote.manage` | body `{ checkedByHuman? }`; draft only (`409` otherwise); an AI-drafted quote needs `checkedByHuman: true` (`400` with `details[0].path = "checkedByHuman"`) |
| GET | `/subscriptions`, `/subscriptions/:id` | `ctl.billing.read` | filters `accountId`, `status` |
| GET | `/invoices`, `/invoices/:id` | `ctl.billing.read` | filters `accountId`, `status`; the newest first |
| POST | `/invoices/:id/record-transfer` | `ctl.billing.manage` | body `{ reference (3–64, our statement reference) }`; open or overdue only (`409`); one transaction: `manual` payment with the reference, invoice `paid`; no other overdue invoice: dunning cleared, past-due subscriptions `active`; else `overdueMinor` = what is still owed → `{ invoice, payment }` |
| POST | `/invoices/:id/payment-link` | `ctl.billing.manage` | creates or reuses a Razorpay Payment Link (`{ url, expiresAt }`, card/UPI/netbanking only, `accept_partial: false`, billing contact name+email only) for an `open`/`overdue` INR invoice of an Indian account (else `409`; `409` if Razorpay is off; D62, NEX-107) |
| POST | `/billing/lago-webhook` | HMAC signature (`X-Lago-Signature`) | Lago webhook (NEX-111, D51): no staff cookie or dev header; raw body ≤ 256 KB verified in constant time with `NEXUS_CONTROL_LAGO_WEBHOOK_KEY` (empty key or bad signature → `401`, oversize → `413`); deduplicated by raw-body SHA-256 (`200` no-op on replay); `invoice.created` (finalized only, drafts ignored) inserts an `open` `Invoice` (`inv-` + 12 hex, `INV-<year>-<6-digit>`, tax scheme IN → `gst`, EU/GB → `vat`, else `none`; unknown account or mismatched totals → `422`) and best-effort creates a Razorpay payment link for open INR IN invoices; `invoice.payment_status_updated` (`succeeded` → `paid` + `paidAt`; `failed` stays `open`); unknown events → `200` ignored |
| POST | `/billing/razorpay-webhook` | HMAC signature (`X-Razorpay-Signature`) | Razorpay webhook (NEX-107, D62): no staff cookie or dev header; raw body ≤ 256 KB verified in constant time (hex HMAC-SHA256 with `NEXUS_CONTROL_RAZORPAY_WEBHOOK_SECRET`, missing/bad → `401`, oversize → `413`); deduped on `X-Razorpay-Event-Id`; `payment_link.paid` validates link ownership, exact amount and currency (`422` on mismatch), settles invoice + `razorpay` payment + clears dunning + activates past-due subs, then notifies Lago (`mark_paid`; retries via `billing_sync` on failure); `payment_link.expired` marks the link expired; other events `200` ignored |
| GET | `/payments` | `ctl.billing.read` | filters `invoiceId`, `status` |
| GET | `/credit-notes` | `ctl.billing.read` | filter `invoiceId` |
| GET | `/dunning`, `/dunning/:accountId` | `ctl.billing.read` | filter `stage` |
| GET | `/usage` | `ctl.usage.read` | filters `accountId`, `metric`, `tenantId`, `deploymentId`, `month` (`latest` = the newest record of each count, or `YYYY-MM`; else `400`); counts only; the newest first |
| GET | `/licences`, `/licences/:id` | `ctl.licence.read` | filters `accountId`, `state`, `edition` (NEX-103) |
| GET | `/licence-files/:id` | `ctl.licence.issue` | the `nexus-licence/1` file, **really signed** (Ed25519 in OpenBao Transit, key `nexus-licence`); `signingKeyId` = `nexus-licence:v<N>`; a licence without a signed file is signed on first download; installs verify it offline with the public key |
| POST | `/licences/:id/renew` | `ctl.licence.issue` | expiry and support end + 1 year (a perpetual licence stays perpetual), state `active`, new signed file and fingerprint in one transaction; revoked → `409` |
| GET | `/deployments`, `/deployments/:id` | `ctl.fleet.read` | filters `kind`, `region`, `accountId`, `health`, `channel` (NEX-113) |
| GET | `/health-signals`, `/health-signals/:deploymentId` | `ctl.fleet.read` | filter `deploymentId`; latest check-in only; not shown to partner users |
| POST | `/agent/health` | agent bearer token | `Authorization: Bearer <token>` issued by `nexus-control-agent-token` (SHA-256 stored; no staff cookie, no CSRF); body = `HealthSignal` without `deploymentId` (strict, ≤ 4 KB); `204` upserts signal and updates deployment `version`, `lastCheckInAt` (server time), `telemetryEnabled` and derived `health` (`degraded` if uptime < 99%, error rate ≥ 2%, p95 latency ≥ 1500 ms or disk ≥ 90%, else `healthy`); unknown/revoked token `401`, air-gapped `403`, > 4 KB `413`, invalid/extra field `422`, > 1 per 60 s `429` |
| POST | `/agent/launch` | agent bearer token | `{ at, tenants: [{ tenantId, institutions, live, steps }] }`, at most 1,000 tenants and one report per 60 s; `204`. A tenant that Control does not know on this server is dropped; `403` air-gapped, `422` extra fields or impossible counts, `429` |
| GET | `/launch-reports` | `ctl.project.read` | filter `accountId` → `Page<LaunchReport>`; partners see only their accounts |
| GET | `/releases`, `/releases/:id` | `ctl.release.read` | filters `channel`, `status`; not shown to partner users (NEX-115) |
| POST | `/releases/:id/publish` | `ctl.release.manage` | body `{ notesReviewed? }`; draft only (`409`); AI-drafted notes without `notesReviewed: true` → `422`; requires stored `signed_manifest` verified against OpenBao `nexus-release` public keys matching version & channel (else `409`) → `Release` (NEX-130) |
| GET | `/rollouts` | `ctl.release.read` | filters `releaseId`, `status`; not shown to partner users |
| POST | `/rollouts/:id/start` | `ctl.release.manage` | no body; published release + `pending` ring + every earlier ring `done` (else `409`) → `Rollout` (`running`, `startedAt` set; real installs move themselves; `POST /agent/health` marks a running ring `done` once all its deployments report that release's version or newer) (NEX-130) |
| GET | `/agent/update` | agent bearer token | `Authorization: Bearer <token>` (same check as `/agent/health`, no cookie); returns `200 { release, manifest }` for the newest published, signed release with a stored `nexus-release/1` manifest (imported by `nexus-control-release-import`, NEX-117) on the deployment's channel newer than its version, pre-releases only on `preview`, `minUpgradeFrom` ≤ deployment version, listed in a `running` or `done` rollout — or `200 { release: null, manifest: null }`; unknown/revoked `401`, air-gapped `403`, > 1 per 60 s `429` |
| GET | `/agent/commands` | agent bearer token | `Authorization: Bearer <token>` (D60, NEX-128; no staff cookie); expires past-due rows (and fails the job step that waited, D63, NEX-139), returns up to 20 oldest unexpired `pending`/`delivered` commands as `{ items: [{ command, signature }] }` (`nexus-command/1` canonical JSON signed with OpenBao Ed25519 `nexus-command`), and marks `pending` → `delivered`; unknown/revoked `401`, air-gapped `403`, > 1 per 30 s `429` |
| POST | `/agent/commands/:id/result` | agent bearer token | body `{ status: done \| failed \| rejected, result: object ≤ 4 KB }` → `200 { id, status }`; only the deployment's own command (`404` otherwise), once only (`409` after final status or expiry; a late result expires the command and fails its job step, D63), oversize `413`, air-gapped `403`; logs ids, kind and status only |
| GET | `/tickets`, `/tickets/:id` | `ctl.ticket.read` | filters `accountId`, `status`, `priority`, `assigneeStaffId`; partners see only their accounts' tickets (NEX-122) |
| GET | `/ticket-replies` | `ctl.ticket.read` | filter `ticketId`; joined through visible tickets (never by reply id alone) |
| POST | `/tickets/:id/replies` | `ctl.ticket.reply` | body `{ body (1–5000, trimmed), internal }` → `201 TicketReply`; invisible → `404`, closed → `409`, invalid/extra field → `400 invalid_request`; assigns unassigned tickets to replier, public reply sets `waiting_customer` (clearing `resolvedAt`), internal note moves `new` → `open` and preserves other statuses (incl. `resolved` + `resolvedAt`); logs ids only |
| GET | `/sla-policies`, `/sla-policies/:slaTier` | `ctl.ticket.read` | response/resolution minute targets per tier; not shown to partner users |
| GET | `/kb-articles`, `/kb-articles/:id` | `ctl.ticket.read` | filters `locale`, `slug`; not shown to partner users |
| GET | `/extensions`, `/extensions/:id` | `ctl.extension.read` | filter `accountId`; read-only (`control_app` SELECT only, NEX-123) |
| GET | `/extension-compatibility` | `ctl.extension.read` | filters `extensionId`, `releaseVersion`, `result`; not shown to partner users |
| GET | `/projects`, `/projects/:id` | `ctl.project.read` | filters `accountId`, `status`, `kind`; read-only |
| GET | `/sandboxes`, `/sandboxes/:id` | `ctl.sandbox.read` | filters `kind`, `status`, `accountId`; unattached sales demos (`accountId: null`) are not shown to partner users |
| GET | `/deals` | `ctl.deal.read` | filters `partnerId`, `accountId`, `status`; read-only (`control_app` SELECT only); partners see only their accounts' deals (NEX-124) |
| GET | `/commissions` | `ctl.partner.read` | filters `partnerId`, `status`; not shown to partner users |
| GET | `/metrics`, `/metrics/:month` | `ctl.analytics.read` | stored monthly business snapshots (`YYYY-MM`, ARR = 12 × MRR); not shown to partner users |
| GET | `/account-health`, `/account-health/:accountId` | `ctl.analytics.read` | filter `churnRisk`; AI-estimated score + message-key reasons; partners see only their accounts' health |
| GET | `/sub-processors`, `/certifications` | `ctl.trust.read` | list only (`control_app` SELECT only); not shown to partner users (NEX-126) |
| GET | `/incidents`, `/incidents/:id` | `ctl.trust.read` | filters `status`, `severity`; newest detected first; not shown to partner users |
| GET | `/public-trust/status`, `/public-trust/incidents`, `/public-trust/certificates` | `ctl.trust.read` | the public trust centre as staff see it; not shown to partner users (D269, NEX-689) |
| PATCH | `/public-trust/components/:code` | `ctl.trust.manage` | body `{ status }` → `ServiceStatus`; the overall state follows the worst part |
| POST | `/public-trust/incidents` | `ctl.trust.manage` | body `{ title, impact, componentCodes, message }` → `201`, state `investigating`; unknown part → `400` |
| POST | `/public-trust/incidents/:id/updates` | `ctl.trust.manage` | body `{ status, message }` → `201`; a resolved incident is closed (`409`); published updates never change |
| POST, PATCH | `/public-trust/certificates`, `/public-trust/certificates/:id` | `ctl.trust.manage` | dates only for `certified` / `expired`, a report only for `certified` (else `400`); `reportAccess: none` removes the report. `nexus-control-trust-report <id> <file.pdf> --access public\|nda` adds the file (PDF ≤ 10 MB) |
| GET | `/public/trust` | public (no auth) | status, incidents (newest 200), certificates and sub-processors in one answer; what installations copy; no customer data |
| GET | `/public/trust/reports/:fileId` | public (no auth) | PDF of a `public` report while its certificate is valid, else `404` |
| GET | `/dpas` | `ctl.trust.read` | filter `accountId`; partners see only their accounts' DPAs |
| GET | `/broker-requests`, `/broker-requests/:id` | `ctl.broker.read` | filters `accountId`, `status`, `ticketId`; partners see only their accounts' requests (NEX-125) |
| POST | `/broker-requests` | `ctl.broker.request` | body `{ accountId, tenantId, ticketId?, reason, modules, mode, durationHours }`; M83 in modules → `422`, unknown account/tenant → `404`, no reachable deployment / self-hosted / air-gapped → `409`; inserts `pending` request (`acr-` + 16 hex) and queues signed `access_request.file` D60 command for the tenant's cell (24 h TTL) → `201 BrokerRequest` |
| GET | `/broker-sessions` | `ctl.broker.read` | filter `requestId`; read-only (`control_app` SELECT only); not shown to partner users |
| GET | `/break-glass-cases`, `/break-glass-cases/:id` | `ctl.broker.read` | filter `accountId`; read-only (`control_app` SELECT only); partners see only their accounts' cases |
| POST | `/agent/access-decisions` | agent bearer token | body `{ items: [{ requestId, status: approved \| denied \| expired \| revoked, decidedAt }] }` (≤ 50); updates only requests routed to the calling deployment (first decision wins; `revoked` / `ended` may follow `approved`; `expired` → `ended`); returns `{ updated, ignored }` |
| GET | `/provisioning-jobs`, `/provisioning-jobs/:id` | `ctl.provisioning.read` | filters `status`, `tenantId`; not shown to partner users (NEX-121) |
| POST | `/provisioning-jobs` | `ctl.provisioning.manage` | body `ProvisioningRequest`; visible non-self-hosted account matching `deliveryModel`, reachable cell and executive/technical contact (else `404` / `409`); creates `pending` job (`prv-` + 16 hex) and queues signed `tenant.provision` command (`ten-` + 12 hex kept internal until `create_tenant` finishes); command results advance steps and append `tenantId` to the account once; `…/advance` stays unserved (`404`) → `201 ProvisioningJob` (NEX-132) |
| POST | `/provisioning-jobs/:id/retry` | `ctl.provisioning.manage` | failed jobs only (`409` otherwise); queues a fresh signed `tenant.provision` command with the same tenant id → `200 ProvisioningJob` (NEX-132) |
| GET | `/offboarding-jobs`, `/offboarding-jobs/:id` | `ctl.provisioning.read` | filters `accountId`, `status`, `tenantId`; partners see only their accounts' offboarding jobs |
| POST | `/offboarding-jobs` | `ctl.provisioning.manage` | body `{ accountId, tenantId, recipientPem }` (RSA ≥ 3072, else `400`); tenant on visible account and in a reachable cell (else `404` / `409`); `409` if another offboarding or move is open (`pending`/`running`) for the tenant, marked by `details: [{ path: "tenantId", message: "open_job" }]` (D66, NEX-143); queues signed `tenant.freeze` → on done queues `tenant.export` → `201 OffboardingJob` (NEX-134) |
| POST | `/offboarding-jobs/:id/confirm-download` | `ctl.provisioning.manage` | marks `export_downloaded` done after `export_ready` is done (else `409`) → `200 OffboardingJob` (NEX-134) |
| POST | `/offboarding-jobs/:id/retry` | `ctl.provisioning.manage` | only a `failed` job (`409` otherwise, and `409` if another offboarding or move is open for the tenant, D66, NEX-143); re-queues the failed step's signed command — `tenant.freeze`, `tenant.export` for the stored PEM (kept until the export succeeds), or `tenant.destroy_keys` with the two approvals already given — and sets that step `running` → `200 OffboardingJob`; partners `404` (D63, NEX-139) |
| POST | `/offboarding-jobs/:id/approve-destroy` | `ctl.provisioning.manage` | four-eyes approval after `export_downloaded` is done (`409` before or if the same staff member approves twice); second distinct staff member queues signed `tenant.destroy_keys`; on done Control signs and stores a `ShredCertificate` (`shr-…`, Transit Ed25519 `nexus-shred`) and completes the job (NEX-134) |
| GET | `/shred-certificates`, `/shred-certificates/:id` | `ctl.provisioning.read` | filter `tenantId`; signed key-destruction certificates; not shown to partner users |
| GET | `/shred-certificate-keys` | public (no auth) | `{ keyId: base64Ed25519PublicKey }` for offline verification of `ShredCertificate` signatures (NEX-134) |
| GET | `/portability-jobs`, `/portability-jobs/:id` | `ctl.portability.read` | filters `accountId`, `status`, `direction`; encrypted exports always; partners see only their accounts' moves |
| POST | `/portability-jobs` | `ctl.portability.manage` | body `{ accountId, tenantId, direction, toRegion }`; region move with same region → `422`; `409` if another offboarding or move is open (`pending`/`running`) for the tenant, marked by `details: [{ path: "tenantId", message: "open_job" }]` (D66, NEX-143); queues `tenant.import_key` immediately when destination is a SaaS cell → `201 PortabilityJob` (all 7 steps `pending`, NEX-136) |
| POST | `/portability-jobs/:id/confirm` | `ctl.portability.manage` | body `{ step, pem?, fileName?, rows?, chainOk?, checkpointOk? }`; confirms the current pending staff step (`preflight`/`export_encrypted`/`import` for self-hosted, `transfer`, `cutover` updating account region/delivery model/tenants in one tx and starting a NEX-134 offboarding job for SaaS source, `shred_source` for self-hosted source); wrong step or cell-managed step → `409` (NEX-136) |
| POST | `/portability-jobs/:id/retry` | `ctl.portability.manage` | failed portability jobs only (`409` otherwise, and `409` if another offboarding or move is open for the tenant, D66, NEX-143); re-queues or resets from the failed step (a failed **Verify** on a self-hosted destination goes back to the staff **Import** step) → `200 PortabilityJob` (NEX-136, NEX-142 review) |

Partner scoping follows the mocks: rows with an account are visible when it is one the partner manages (and ticket
replies are joined through visible tickets); rows without one (catalogue, payments, credit notes, health signals,
releases, rollouts, SLA policies, KB articles, extension compatibility, unattached sandboxes, commissions, business
metrics, sub-processors, certifications, security incidents, provisioning jobs, shred certificates, broker sessions) are not shown to partner users.
