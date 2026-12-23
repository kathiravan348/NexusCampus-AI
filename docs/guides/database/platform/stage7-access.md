## Stage 7 access (`0133_stage7_access`)

Migration `0133_stage7_access` adds the 37 Stage 7 permissions (`M73`–`M82`) to `permissions`, with `module_id` taken
from the start of the code. Sixteen are marked `sensitive = true` (never part of a provider access grant):

- Group and franchise (`M73`): `m73.franchise.manage`.
- Reports (`M74`): `m74.reports.export`, `m74.schedules.manage`.
- Integrations (`M75`): `m75.integrations.manage`, `m75.apiclients.manage`, `m75.webhooks.manage`.
- Marketplace (`M76`): `m76.extensions.install`, `m76.extensions.approve`.
- Mobile apps (`M77`): `m77.releases.submit`.
- Website (`M78`): `m78.pages.publish`.
- Edge node (`M79`): `m79.edge.manage`, `m79.enrolment.decide`, `m79.conflicts.resolve`.
- Smart campus (`M80`): `m80.devices.manage`, `m80.access.read`.
- Trust centre (`M82`): `m82.residency.read`.

Service status, incidents and certificates are kept by platform staff in Nexus Control, so no institution right exists
for them (D250). Demo seeding (`nexus-seed`) applies the exported Stage 7 grants and module entitlements per institution
type. A teacher gets `m74.reports.read`, `m74.reports.run`, `m78.website.read` and `m82.trust.read`; guardians and
learners get `m82.trust.read` only.
