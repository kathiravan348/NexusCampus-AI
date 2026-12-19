## Stage 6 access (`0099_stage6_access`)

Migration `0099_stage6_access` adds the 60 Stage 6 permissions covering Campus life & services (`M52`–`M56`,
`M60`–`M62`, `M64`–`M70`, `M85`) to `permissions`, with `module_id` derived from the code prefix (`M52`…`M85`).

Twenty-three codes are marked `sensitive = true` (never granted through a provider access grant):

- Transport (`M52`): `m52.boarding.record`.
- Campus cards and wallets (`M56`): `m56.wallet.read`, `m56.wallet.topup`, `m56.wallet.manage`, `m56.limit.set`.
- Visitors and gate (`M60`): `m60.gate.record`, `m60.pickup.verify`.
- Health and clinic (`M61`): `m61.health.read`, `m61.health.record`, `m61.medication.administer`.
- Behaviour, counselling and safeguarding (`M62`): `m62.behaviour.read`, `m62.behaviour.record`,
  `m62.counselling.manage`, `m62.safeguarding.manage`.
- Sports (`M65`): `m65.fitness.record`.
- Trips (`M66`): `m66.consent.give`, `m66.rollcall.record`.
- International and exchange (`M69`): `m69.international.read`, `m69.international.manage`.
- Alumni and fundraising (`M70`): `m70.alumni.read`, `m70.alumni.manage`, `m70.donation.manage`.
- Emergency (`M85`): `m85.muster.record`.

Demo seeding (`nexus-seed`) applies the exported Stage 6 system-role grants and module entitlements per institution
type from `demo_fixtures.json`, matching Stages 4 and 5. No Stage 6 module tables exist yet.
