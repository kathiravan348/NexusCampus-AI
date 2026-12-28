# Owner checklist

> Everything that still waits for you, as of 2026-12-28. Stages 1–11 are released. Nothing here blocks using the demo.
> What Stage 11 tested and left out: [`STAGE-11-RELEASE.md`](STAGE-11-RELEASE.md). Older reports are in git under
> the tag `docs-archive-stage7`.

## 1. Decide

- [ ] What should change in Stage 11, after an own look at the ten institutions and Nexus Control; each change becomes a new task.
- [ ] What should change in Stage 10, after trying the [walkthrough](STAGE-10-WALKTHROUGH.md); each change becomes a new task.
- [ ] What should change in Stage 9, after trying the [walkthrough](STAGE-9-WALKTHROUGH.md); each change becomes a new task (D339).
- [ ] Whether bus positions and door events past their time are also deleted, not only hidden; how long gate restrictions are
      kept (M52, M80, M60).
- [ ] When the staff lists of the remaining modules follow the campus ([security review](STAGE-9-SECURITY.md), part 4).
- [ ] Whether teachers who also drive a school bus may be chosen for classroom cameras; today they may not (M92).
- [ ] The source of the platform's emission factors (M81).
- [ ] Whether lab incident notes (M89) and governance minutes (M90) stay readable in the database or are sealed (D185).
- [ ] Whether the employer review link for internships (M68) is built (D204).
- [ ] Whether learners and families may ask doubts, book sessions and request electives themselves (D107–D109).

## 2. Give business inputs (before the first paying customer)

- [ ] **Prices:** per active learner per year with bands, the per-campus minimum, and the support fee for perpetual licences (D52).
- [ ] **Payments:** live Razorpay keys and a public web address for its notices. A Stripe test account when the first EU
      customer signs; until then EU invoices are paid by bank transfer (D62, D64).
- [ ] **Other providers:** accounts for SMS, email and a live AI model. After that, a check that live AI gets only
      allowed data and that its output is labelled and decided by a person.
- [ ] **Trust page:** the real list of sub-processors, and which certifications to aim for (ISO 27001, SOC 2).
- [ ] **Presentation:** the contact line on the last slide of [`NexusCampus-Introduction.pptx`](../presentation/NexusCampus-Introduction.pptx).

## 3. Check before real users

- [ ] **Hindi and Tamil texts** by native speakers, all stages. Steps: [`TRANSLATIONS.md`](TRANSLATIONS.md).
- [ ] **Real devices:** what is open, and what to check before buying: [`DEVICE-TESTS.md`](DEVICE-TESTS.md).
- [ ] **Real hardware:** attendance reader and bus tracker ([steps](STAGE-9-DEVICE-TEST.md), NEX-883), campus server, meter, and
      a store account for the apps. A map file for the region.
- [ ] **Real camera and recorder** ([steps](STAGE-10-DEVICE-TEST.md), NEX-871): the live picture, the clock and the channel order.
- [ ] **Law on cameras,** for each country: classrooms, and how long recordings and the viewing log are kept (NEX-873).
- [ ] **Helm chart on a live cluster.** Lint, schema and rendering pass.
- [ ] **Single sign-on demo tenant `ten-nb`** in a browser, with M51, M68, M71, M72 and M89, which only it enables.
- [ ] **Database grants:** review the whole-table INSERT and UPDATE grants listed in the
      [Stage 3](STAGE-3-SECURITY.md), [Stage 4](STAGE-4-SECURITY.md), [Stage 5](STAGE-5-SECURITY.md) and
      [Stage 6](STAGE-6-SECURITY.md) security reports.
- [ ] **Before a real institution moves to Stage 11** ([list](STAGE-11-RELEASE.md)): an upgrade, a backup and a restore of a
      Stage 10 install on a throwaway machine. Not tried yet.
- [ ] **Upgrade from a Stage 5 install or older.** The upgrades from 6 to 7, 7 to 8, 8 to 9 and 9 to 10 were tested.
- [ ] **OpenBao auto-unseal** with a cloud key service for production (`deploy/compose/README.md`, `deploy/control/README.md`).
- [ ] **Outside penetration test.**

## 4. Known, not urgent

- Browser tests take about 8 minutes against a target of 3.
- The model chosen for each AI tier is a setting; confirm it when a live provider is connected.
- On this PC, Windows may reserve the dev ports 58061–58460. `net stop winnat` and `net start winnat` as administrator free them.
