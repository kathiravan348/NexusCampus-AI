# Stage 11 release checklist (NEX-909)

> 2026-12-27. **Release approved by the Owner 2026-12-28 (D365).** Security: [STAGE-11-SECURITY.md](STAGE-11-SECURITY.md).

## 1. Results

| Check | Result |
|---|---|
| Full backend and frontend checks | **Pass, 2026-12-28 on `c2bda57c` (after NEX-927).** Backend: format, lint, types, 3,087 tests. Three tests with the real OpenBao were skipped there (this PC serves it on port 57420, the tests ask 58200) and passed in a run of their own with `NEXUS_VAULT_URL`. Frontend: format, lint, types, 7,527 tests, all builds |
| Time of the checks | Over the budget: backend tests 30 minutes (budget 3), Storybook 5 minutes alone (budget 2) |
| Production build of all apps | Pass |
| Browser tests: personas, access (WCAG 2.2 AA, light and dark), en / hi / ta, 360 px, offline | Pass: 119 of 119 in 8.6 minutes (target 3 minutes not met) |
| Backend: security, demo, deployment files, sealed columns, rights, migrations | Pass |
| Rights of the routes for a person without rights | Pass for every module; about 40 were asked for the first time |
| Ten institutions with real data, as principal: 17 to 20 main pages each, desktop in English and phone in Tamil | Pass: no error, no raw id, nothing wider than the phone. One finding, fixed: the gradebook read all 8,760 subjects of the university |
| Campus pages with every tab, at Matric, engineering and the university | Pass (NEX-922) |
| Nexus Control with the ten institutions as customers (NEX-925 to 927) | Pass by hand, desktop and phone, English and Tamil. The browser tests of 2026-12-27 were not repeated after NEX-923, 924 and 925 to 927 |
| Teacher and office of Matric | Pass on the pages they use most |
| Texts | Every text exists in English, Hindi and Tamil. Hindi and Tamil are machine drafts; the new ones are in `TRANSLATIONS.csv` |

## 2. Not done, or not in this release

| Area | What is missing |
|---|---|
| Upgrade of a Stage 10 install, backup and restore | Not tried on a throwaway install. The migration tests pass, and the demo database moved to `0208` in about 20 seconds with 16 million marks; roll calls wait during that time |
| Development database of this PC | Still at `0207`; `nexus-compose-up` moves it |
| Speed | The attendance report of a month takes about 6 seconds at the university |
| Long lists | Lesson plans and syllabus with "all classes" show the notice "This list is very long" at the university; a class shortens it |
| Installer | An install made before NEX-913 needs one run of the script with a temporary root token for anonymous surveys and credentials |

## 3. For the Owner

1. An own look at the screens. On the word of the Owner the planner did the review of the Matric school (NEX-898).
2. Done on 2026-12-28: the full checks ran and pass.
3. The local rules: fees, exam names, boards and calendars (board, "Needed from the Owner").
4. ~~The release of Stage 11.~~ Approved 2026-12-28 (D365). The other items stay open.
5. Real prices, plan names and who pays monthly or yearly (Nexus Control uses the sample price list).
