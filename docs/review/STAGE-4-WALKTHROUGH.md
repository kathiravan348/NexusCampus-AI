# Stage 4 review build — walkthrough

## Run the review build

From the repository root, start the demo with the installed frontend dependencies.

```sh
fnm exec --using=24 -- pnpm --dir frontend review:start
```

Open the local address printed by the command. Pick an institution and role on the sign-in page. Use **Switch user** in the top bar to try the next role and **Switch institution** to return to the picker. Stop the build with Ctrl+C.

For each sign-in below, open the menu and visit every Stage 4 entry (they sit after the Stage 3 entries). Check the page heading and the demo banner. Look for untranslated keys, text that runs off the screen, and records that belong to someone outside the role's scope. Repeat at 360 px using the menu button, and in the light and dark themes. Record findings on the [Stage 4 feedback sheet](STAGE-4-FEEDBACK.md).

On the review machine with Playwright's browser installed, run the automatic checks from the repository root.

```sh
fnm exec --using=24 -- pnpm --dir frontend e2e
```

Open `frontend/playwright-report/index.html` for the results. The persona tests sign in as every demo user and open every page in that user's own menu on desktop and at 360 px, so every Stage 4 screen a role can reach is checked for its heading, the demo banner, console errors and untranslated keys.

## What to look for in Stage 4

- **AI is always labelled and never decides.** Every AI output (tutor answers, lesson drafts, marking suggestions, proctoring flags, risk scores, summaries, path advice, practice feedback, theme summaries) carries an AI label, shows its reasons or sources, and needs a person to accept, share or publish it. AI is a mock in this build.
- **Offline (L2).** Turn the connection off in the browser's developer tools after a page has loaded. Loaded pages stay readable with **Last synced**. Where a screen records work offline (lesson-plan drafts, discussion replies, assignment drafts and submissions, test answers, diary entries), the item shows as waiting and is sent when the connection returns.
- **Privacy.** Minors' details, reading history, buyer e-mail addresses and survey answers stay hidden unless the role may see them. Small survey groups show **Hidden — fewer than … responses**. Risk scores never reach families.
- **Read-only modules.** Library, Test prep, Courses & sessions, Academics, Online store, Surveys and Credentials only read data in this build (D94, D95). Writes such as loans, bookings, purchases, registration decisions and survey answers come after the freeze.

## Which Stage 4 entries each role sees

Every institution has **Curriculum**, **Courses**, **Content**, **Assignments**, **Online tests**, **AI tutor and learning paths**, **Live classes**, **Inclusion support**, **Library**, **Surveys**, **Credentials** and **Early warning**. Each institution type adds its own:

| Institution | Extra Stage 4 entries |
|---|---|
| Little Steps (early years) | **Early years diary**, **Portfolios and media** |
| Riverside School (K–12 group) | **Portfolios and media** |
| Northbridge University (higher education) | **Proctoring review**, **Academics** |
| Apex Coaching (test prep) | **Proctoring review**, **Test prep**, **Online store** |
| Harmony Music Academy (skills) | **Courses & sessions**, **Online store**, **Portfolios and media** |

Roles narrow this further. **Administrators** see every entry their institution has. **Teachers** see the teaching entries but not **Proctoring review**. **Guardians** see **Early years diary** (Little Steps), **Library**, **Credentials** and **Portfolios and media** where offered. **Learners** see **Courses**, **Content**, **Assignments**, **Online tests**, **Live classes**, **Library**, **Credentials** and **Portfolios and media** where offered. A **No access** page should offer a way home and reveal no records.

## Walkthrough per institution

### Little Steps — early years

1. **Administrator** — **Curriculum**: open an outcome framework and the syllabus coverage. **Early years diary**: pick a child and a day, read the entries. **Portfolios and media**: open a portfolio and the media library; check consent states. **Early warning**: open a risk score and read its reasons before any decision.
2. **Teacher** — **Early years diary**: record an entry (try it offline and watch it wait, then send). **Inclusion support**: open a support plan, its goals and accommodations. **AI tutor and learning paths**: check that AI text is labelled.
3. **Guardian** — **Early years diary**: only the own child's day. **Portfolios and media**: the child's portfolio and the media-sharing answer (allow or opt out). **Credentials**: **Your children's credentials** (none in this demo).

### Riverside School — K–12 group, North and South campuses

1. **Administrator** — **Curriculum**: draft a lesson plan, submit it, then approve or return it. **Content**: open the library, run an accessibility check, publish an item; open the lesson editor and check that AI drafts are labelled. **Surveys**: open **Autumn Term Staff Workload Pulse** and check the hidden result. **Credentials**: all issued credentials, **Templates**, and **Check a code** (a valid code shows the credential and institution, never the holder).
2. **Teacher** — **Assignments**: open a submission, the feedback and the AI marking suggestion (a person decides). **Online tests**: test list, a test, attempts and item statistics. **Live classes**: schedule a session and publish an AI summary. **Library**: catalogue, a record's copies, **My library**.
3. **Guardian** — **Library** (own borrowing only), **Credentials** (the linked children's), **Portfolios and media**. No risk scores anywhere.
4. **Learner** — **Assignments**: save a draft offline and submit. **Online tests**: take a test, answer offline, submit. **Courses**: open a course and reply in a discussion. **Credentials**: **Your credentials** only.

### Northbridge University — higher education

1. **Administrator** — **Academics**: **Requirements**, **Registration → View requests** on the open spring window, **Learners** (degree audit, theses, draft AI path advice). **Proctoring review**: open a session, review flags and make an identity decision; check there is no emotion or biometric data. **Surveys**: open **CS101 Lab Experience Check-in** (results, published AI summary) and **CS101 Instructor Feedback** (draft summary). **Credentials**: the revoked credential shows its date and reason.
2. **Teacher** — **Academics → Learners**: the eligible audit says a person confirms graduation; draft advice is not shown. **Surveys**: only surveys addressed to staff appear.
3. **Guardian** — **Credentials**: the credential the learner hid does not appear.
4. **Learner** — **Online tests**, **Courses**, **Assignments**, **Credentials** (own, including the revoked one).

### Apex Coaching — test prep

Apex opens in Tamil: compare a few screens in English with **Switch language**.

1. **Administrator** — **Test prep**: open a series, pick a test, check ranks with a negative score shown as negative; **Doubts → Show answers** (AI answer labelled with sources); **Learners** (AI weak-topic plans, parent reports). **Online store**: products (AI-drafted copy badge), orders (**Show details**: totals match the lines), **Affiliates**. **Proctoring review**.
2. **Teacher** — **Online store**: no **Affiliates** tab; buyer e-mails are shortened. **Test prep**: doubts and learner reports.
3. **Guardian** and **Learner** — no **Test prep** or **Online store** entry in this build.

### Harmony Music Academy — skills

1. **Administrator** — **Courses & sessions**: courses with packs (trial pack badged), **Sessions → Upcoming / Past**, open the make-up session's bookings. **Online store**: products, coupons, orders. **Portfolios and media**.
2. **Teacher** — **Courses & sessions → Learners**: packs, level exams and AI practice feedback (draft or shared). Other teachers show as **Staff member** in this build.
3. **Guardian** and **Learner** — no **Courses & sessions** entry in this build; **Library**, **Credentials** and **Portfolios and media** where shown.

## Known limits of this build

- All data is fictional demo data held in the browser; changes reset when the build restarts.
- AI answers, drafts, scores and summaries are fixed mock text behind the AI gateway (M11); no model is called.
- Library, Test prep, Courses & sessions, Academics, Online store, Surveys and Credentials are read-only (D94, D95). Surveys and the store are staff-only for now.
- Other staff members' names show as **Staff member** where the demo data has no staff directory.
- Outside services (live-class providers, originality checks, payments) use a demo provider.
