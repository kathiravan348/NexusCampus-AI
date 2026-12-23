# Stage 7 review build — walkthrough

## Run the review build

From the repository root, start the demo with the installed frontend dependencies.

```sh
fnm exec --using=24 -- pnpm --dir frontend review:start
```

Open the local address shown in the terminal. Pick a demo institution and role. Use **Switch user** to try the next role and **Switch institution** to return to the institution picker. Stop the preview with Ctrl+C.

For each role in the table below, open every Stage 7 menu item listed for that role and follow its row in **Screen walkthroughs**. Check the page heading, **Demo data. Nothing on this screen is real.**, and the actions expected for the role. Repeat at 360 px using the menu button, check light and dark, and try Hindi on Riverside and Tamil on Apex. Record any raw message keys, clipping or unexpected access in the [Stage 7 feedback sheet](STAGE-7-FEEDBACK.md). Reloading the page puts the demo data back as it was.

Run the automatic checks from the repository root.

```sh
fnm exec --using=24 -- pnpm --dir frontend e2e
```

With installed Chrome on Windows, set `$env:NEXUS_E2E_CHROME = '1'` first if the bundled browser is unavailable. Open `frontend/playwright-report/index.html` for the results. Desktop and 360 px open each of the 19 demo sign-ins and visit its own menu. The suite also checks offline behaviour, languages, pseudo-locale, accessibility and the Control preview.

## Menus by institution and role

The seven common entries for administrators are **Reports & dashboards** (M74), **Integrations** (M75), **Marketplace** (M76), **Mobile apps** (M77), **Website** (M78), **Campus servers** (M79) and **Trust centre** (M82).

| Demo sign-in | Administrator | Teacher | Guardian | Learner |
|---|---|---|---|---|
| Little Steps — early years | Seven common entries | M74, M78, M82 | M82 | — |
| Riverside Education Group — a K–12 group with two campuses | Seven common entries, M73, M80, M81 | M74, M78, M82 | M82 | M82 |
| Northbridge University — higher education | Seven common entries, M80, M81 | M74, M78, M82 | M82 | M82 |
| Apex Coaching — test prep | Seven common entries | M74, M78, M82 | M82 | M82 |
| Harmony Music Academy — skills | Seven common entries | M74, M78, M82 | M82 | M82 |

**Group & franchise** (M73) is for groups only, so use Riverside. **Smart campus** (M80) and **Sustainability** (M81) are for schools and universities: use Riverside or Northbridge. Anyone, without signing in, can open the public trust page at `/trust`.

## Screen walkthroughs

| Menu item | What to open and check |
|---|---|
| M73 **Group & franchise** | At Riverside, administrator opens **Figures** and checks that only totals appear and a small count reads **Hidden: fewer than 5 people**; accepts or dismisses one of the **AI comparisons** and confirms no figure changes. In **Shared catalogue**, publish a draft, let an institution use it, then retire it. In **Group settings**, change a value, lock it, and try to lock one that an institution has set for itself (refused). In **Franchise**, issue a draft royalty statement and correct an issued one: the old one stays, marked **Replaced by a correction**. Confirm teachers, guardians and learners do not see the menu item and get **No access** at its address. |
| M74 **Reports & dashboards** | Administrator opens **Reports**, chooses **Show results**, makes a **New report**, edits and deletes it, and makes an export file. In **Dashboards**, make one, add a report, look at the chart and the table below it. In **Schedules**, pause and resume one and check that only staff can receive it. In **AI drafts**, choose **Save as report** and confirm the AI ran nothing. Teacher runs a shared report and sees only rows that the teacher may see elsewhere; **Export**, **New report**, **Schedules** and **AI drafts** do not appear. |
| M75 **Integrations** | Administrator adds a service in **Connections** (it stays **Not finished**), disconnects one and removes it. Decide one of the **Suggested matches**. In **API clients**, make a client, check that its secret is shown once and only the last four characters afterwards, then pause, resume and revoke it. In **Webhooks**, check that only the host is shown and that an address without `https://` is refused. |
| M76 **Marketplace** | Administrator opens **Browse**, reads **What it asks to do** and chooses **Ask to add**. In **Added here**, choose **Approve**: nothing is ticked at first. Allow part of what it asks for, **Install** it, then **Remove** it. Turn down another one and check that a reason is needed. |
| M77 **Mobile apps** | Administrator opens **Apps**, edits the names, asks for a build with a version that is too low (refused) and with a higher one, and stops it. Use **Send to the store** on a finished build and check that **For everyone** opens only after testers had it. In **Signing keys**, choose **Replace** and confirm that the key itself is never shown. |
| M78 **Website** | Administrator opens a page, chooses **Edit** and saves: the page online stays as it is and a draft appears beside it. **Publish** the draft, **Take down** a page, and take the site offline and online again. In **AI drafts**, accept one and confirm that it becomes a draft page, not a page online. Teacher sees published pages only and no buttons. |
| M79 **Campus servers** | Administrator chooses **Add a campus server**: the joining code is shown once. In **Joining requests**, let in a request made by someone else; the person who made a code cannot decide it. In **Sync conflicts**, check that a safety record can only keep the central version. Try to **Retire** a server that still has changes waiting and read the warning. |
| M80 **Smart campus** | At Riverside or Northbridge, administrator adds a device, chooses **Start**, then **Withdraw certificate** and **New certificate**. In **Door events**, confirm that nothing says who passed. In **Energy ideas**, accept or dismiss one and confirm that no device changes. |
| M81 **Sustainability** | At Riverside or Northbridge, administrator chooses **Enter usage**: a trip total for fewer than five people is refused, and so is a second entry for the same days. In **Carbon reports**, make a report, write its text or use the one suggested by AI, and approve it. Withdraw an approved report and check that it stays withdrawn. In **Emission factors**, add an own factor and see the earlier one end. |
| M82 **Trust centre** | Every role opens **Service status**, **Certifications** and **Who processes data**. **Where our data is kept** appears for administrators only and shows their own institution only. Open `/trust` without signing in and change **Language**: nothing there names an institution or a person. |

## Connection, privacy and known limits

- **Offline level:** every Stage 7 screen needs a connection (L0). Offline it says so and shows no saved rows, because an old copy of a server, device, key or report would mislead.
- **AI:** comparisons, report drafts, field matches, page drafts, energy ideas and report texts are labelled as AI. A person decides each one, and nothing is run, published, sent or switched by the AI.
- **Secrets:** API, webhook and joining codes are shown once. App signing keys are never shown.
- **Privacy checks:** run each one with an administrator and one narrower role. Small group counts stay hidden, door events name nobody, travel is a total of at least five people, and reports show each person only what that person may see.
- **Known limits:** the review build uses fictional demo data and mock AI. Nothing is sent to an app store, an outside service, a webhook address, a campus server or a device. Pictures cannot be added to web pages yet, and matched fields cannot be edited. There is no vocational or online-school demo sign-in, so those types are untested here. Hindi and Tamil texts still need a native reader.
