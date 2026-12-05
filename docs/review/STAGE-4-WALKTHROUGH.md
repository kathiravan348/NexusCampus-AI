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
- **Write screens added after the freeze (D112).** Library circulation and holds, Test prep doubts and plan sharing, Courses & sessions purchases and bookings, Academics registration decisions and advice review, Online store publish / archive / coupons / refunds, survey answers, and credential issue / revoke / hide. Files can be uploaded in **Content** and **Portfolios and media**, and portfolios can be exported (D126–D131). Each write sits on the existing page and shows only to a role allowed to make it.
- **Online-only writes.** Most writes need a connection: offline, their buttons are disabled with **Connect to save** (uploads and exports say they need a connection). Only issuing a library copy, booking a session and answering a survey are saved on the device and sent later. A conflict (someone changed the record first) shows a fixed message asking you to refresh; it never shows another person's details.

## Which Stage 4 entries each role sees

Every institution has **Curriculum**, **Courses**, **Content**, **Assignments**, **Online tests**, **AI tutor and learning paths**, **Live classes**, **Inclusion support**, **Library**, **Surveys**, **Credentials** and **Early warning**. Each institution type adds its own:

| Institution | Extra Stage 4 entries |
|---|---|
| Little Steps (early years) | **Early years diary**, **Portfolios and media** |
| Riverside School (K–12 group) | **Portfolios and media** |
| Northbridge University (higher education) | **Proctoring review**, **Academics** |
| Apex Coaching (test prep) | **Proctoring review**, **Test prep**, **Online store** |
| Harmony Music Academy (skills) | **Courses & sessions**, **Online store**, **Portfolios and media** |

Roles narrow this further. **Administrators** see every entry their institution has. **Teachers** see the teaching entries but not **Proctoring review**. **Guardians** see **Early years diary** (Little Steps), **Library**, **Surveys**, **Credentials** and **Portfolios and media** where offered. **Learners** see **Courses**, **Content**, **Assignments**, **Online tests**, **Live classes**, **Library**, **Surveys**, **Credentials** and **Portfolios and media** where offered. Only **Administrators** get the library desk, purchases and bookings, registration decisions, store changes and credential issuing; **Teachers** also answer doubts, share plans and upload files. A **No access** page should offer a way home and reveal no records.

## Walkthrough per institution

### Little Steps — early years

1. **Administrator** — **Curriculum**: open an outcome framework and the syllabus coverage. **Early years diary**: pick a child and a day, read the entries. **Portfolios and media**: open a portfolio and the media library; check consent states. Upload a photo (a learner tagged unless it is staff only) and use **Open file**; try it offline and see the form disabled. **Early warning**: open a risk score and read its reasons before any decision.
2. **Teacher** — **Early years diary**: record an entry (try it offline and watch it wait, then send). **Inclusion support**: open a support plan, its goals and accommodations. **AI tutor and learning paths**: check that AI text is labelled.
3. **Guardian** — **Early years diary**: only the own child's day. **Portfolios and media**: the child's portfolio and the media-sharing answer (allow or opt out); **Request export** as ZIP, then **Download** once it is ready (a PDF export stays queued: not available yet). **Credentials**: **Your children's credentials** (none in this demo).

### Riverside School — K–12 group, North and South campuses

1. **Administrator** — **Curriculum**: draft a lesson plan, submit it, then approve or return it. **Content**: open the library, run an accessibility check, publish an item; open the lesson editor and check that AI drafts are labelled; upload a teaching file (pick the kind first; a wrong file type is refused before sending) and use **Open file** on an asset. **Library → Circulation**: issue a copy to a borrower (also offline: it waits, then sends), then **Return** and **Renew** a current loan. **Surveys**: open **Autumn Term Staff Workload Pulse** and check the hidden result. **Credentials**: all issued credentials, **Templates**, and **Check a code** (a valid code shows the credential and institution, never the holder). **Issue credential**: an active template, a learner and up to ten portfolio entries as evidence; the new verification code is shown. **Revoke** an issued one with a reason.
2. **Teacher** — **Assignments**: open a submission, the feedback and the AI marking suggestion (a person decides). **Online tests**: test list, a test, attempts and item statistics. **Live classes**: schedule a session and publish an AI summary. **Library**: catalogue, a record's copies, **My library**. **Surveys**: **Answer** **Spring Term Staff Pulse** (a rating, an optional comment); it then shows **Answered**.
3. **Guardian** — **Surveys**: **Answer** **Family Communication Check-in** (also offline: it waits, then sends). **Library** (own borrowing only, no write buttons), **Credentials** (the linked children's; one the learner hid is not shown), **Portfolios and media** (request and download an export). No risk scores anywhere.
4. **Learner** — **Assignments**: save a draft offline and submit. **Online tests**: take a test, answer offline, submit. **Courses**: open a course and reply in a discussion. **Library**: **Renew** an own loan, **Place hold** on a record with no copy available (the queue position shows), then **Cancel hold**. **Credentials**: **Your credentials** only; **Hide from family**, then switch to the guardian to check it is gone, and **Show to family** again.

### Northbridge University — higher education

1. **Administrator** — **Academics**: **Requirements**, **Registration → View requests** on the open spring window: **Confirm**, **Waitlist** and **Reject** (with a confirm step) submitted requests; a decided request shows who decided and when. **Learners** (degree audit, theses, draft AI path advice): mark draft advice as checked (the confirm says AI made it). **Proctoring review**: open a session, review flags and make an identity decision; check there is no emotion or biometric data. **Surveys**: open **CS101 Lab Experience Check-in** (results, published AI summary) and **CS101 Instructor Feedback** (draft summary). **Credentials**: the revoked credential shows its date and reason.
2. **Teacher** — **Academics → Learners**: the eligible audit says a person confirms graduation; draft advice is not shown. **Surveys**: only surveys addressed to staff appear.
3. **Guardian** — **Credentials**: the credential the learner hid does not appear.
4. **Learner** — **Online tests**, **Courses**, **Assignments**, **Credentials** (own, including the revoked one). **Surveys**: the two closed CS101 surveys show **Open**; **Answer** **CS101 Spring Lab Pulse** (anonymous — no name is stored).

### Apex Coaching — test prep

Apex opens in Tamil: compare a few screens in English with **Switch language**.

1. **Administrator** — **Test prep**: open a series, pick a test, check ranks with a negative score shown as negative; **Doubts → Show answers** (AI answer labelled with sources); answer a doubt, **Mark as checked** on an AI answer, **Close doubt**. **Learners** (AI weak-topic plans, parent reports): **Share plan** on a draft AI plan (the confirm says the learner will see it). **Online store**: products (AI-drafted copy badge), orders (**Show details**: totals match the lines), **Affiliates**; **Publish** a draft product (the confirm warns about AI-drafted copy), **Archive** a published one, switch a coupon off and on, **Refund** a paid order (the confirm shows the total). **Proctoring review**.
2. **Teacher** — **Online store**: no **Affiliates** tab and no write buttons; buyer e-mails are shortened. **Test prep**: answer, check and close doubts; share a plan.
3. **Guardian** and **Learner** — no **Test prep** or **Online store** entry in this build.

### Harmony Music Academy — skills

1. **Administrator** — **Courses & sessions**: courses with packs (trial pack badged), **Sessions → Upcoming / Past**, open the make-up session's bookings. **Learners**: record a pack purchase (a paid pack needs the learner's fee invoice; a second trial is refused). Under the scheduled session on 31 July 2027, book a learner with an active pack (also offline; record a purchase first if no pack is active), then cancel a booking and choose **Who cancels?**. **Online store**: products, coupons, orders, and the same store changes as at Apex. **Portfolios and media**.
2. **Teacher** — **Courses & sessions → Learners**: packs, level exams and AI practice feedback (draft or shared). Other teachers show as **Staff member** in this build.
3. **Guardian** and **Learner** — no **Courses & sessions** entry in this build; **Library**, **Credentials** and **Portfolios and media** where shown.

## Known limits of this build

- All data is fictional demo data held in the browser; changes reset when the build restarts.
- AI answers, drafts, scores and summaries are fixed mock text behind the AI gateway (M11); no model is called.
- Test prep, Courses & sessions, Academics and the Online store are staff-only. Learners and families have no requests, purchases or bookings of their own yet, and staff cannot create surveys or templates.
- **Demo dates (D135):** the surveys you can answer stay open until the end of each academic year (Northbridge 14 May 2027, Riverside 21 July 2027), and Harmony's last bookable session is on 31 July 2027. After that, new demo rows are needed. Each survey can be answered once per person.
- Other staff members' names show as **Staff member** where the demo data has no staff directory.
- Outside services (live-class providers, originality checks, payments) use a demo provider.
