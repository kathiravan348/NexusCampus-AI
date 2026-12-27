# Stage 11 release checklist (NEX-909)

> 2026-12-27. **Waits for the decision of the Owner.** Security: [STAGE-11-SECURITY.md](STAGE-11-SECURITY.md).

## 1. Results

| Check | Result |
|---|---|
| Full backend and frontend checks | **Not run since NEX-907, on the word of the Owner.** Each task since then ran types, lint and the tests of the modules it touched |
| Production build of all apps | Pass |
| Browser tests: personas, access (WCAG 2.2 AA, light and dark), en / hi / ta, 360 px, offline | Pass: 119 of 119 in 8.6 minutes (target 3 minutes not met) |
| Backend: security, demo, deployment files, sealed columns, rights, migrations | Pass |
| Rights of the routes for a person without rights | Pass for every module; about 40 were asked for the first time |
| Ten institutions with real data, as principal: 17 to 20 main pages each, desktop in English and phone in Tamil | Pass: no error, no raw id, nothing wider than the phone. One finding, fixed: the gradebook read all 8,760 subjects of the university |
| Campus pages with every tab, at Matric, engineering and the university | Pass (NEX-922) |
| Teacher and office of Matric | Pass on the pages they use most |
| Texts | Every text exists in English, Hindi and Tamil. Hindi and Tamil are machine drafts; the new ones are in `TRANSLATIONS.csv` |

## 2. Not done, or not in this release

| Area | What is missing |
|---|---|
| Upgrade of a Stage 10 install, backup and restore | Not tried on a throwaway install. The migration tests pass, and the demo database moved to `0208` in about 20 seconds with 16 million marks; roll calls wait during that time |
| Development database of this PC | Still at `0207`; `nexus-compose-up` moves it |
| Speed | The attendance report of a month takes about 6 seconds at the university |
| Long lists | Lesson plans and syllabus with "all classes" show the notice "This list is very long" at the university; a class shortens it |
| Shop till | Offers the first 2,000 wallets only (NEX-924); door tap and canteen find every card since NEX-923 |
| Installer | An install made before NEX-913 needs one run of the script with a temporary root token for anonymous surveys and credentials |

## 3. For the Owner

1. An own look at the screens. On the word of the Owner the planner did the review of the Matric school (NEX-898).
2. Whether the full checks run once before the release. The planner advises it.
3. The local rules: fees, exam names, boards and calendars (board, "Needed from the Owner").
4. The release of Stage 11.
