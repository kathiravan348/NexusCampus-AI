# User guide

> State as of: 2026-12-27 (Stage 10 finding an incident on the recorder, watching cameras live, choosing who may watch cameras, list of cameras and recorders, learner leave for families and staff, own numbers on the home page with a weekly summary, figures at the top of admissions, learners, attendance, fees, marks, exams, courses, homework, tests, the library, early years, HR, payroll, staff time, stock, purchasing, the service desk, transport, hostel, canteen, store, events and trips, report trends, comparisons and the rows behind a number, needs-attention list and first figures for leaders, teachers, people who manage fees, transport and gate staff, parents and learners; Stage 9 live bus map and trip replay, stop locations on a map, bus position sources, arrival checks, reader trial, reader duties, attendance readers, door event retention, device simulator, connector setup, gate desk and pickup, bus attendance, clearance, family messages, pickup changes, breakdown transfers, adult trip consent, journey attendance checkpoints, trip buses/groups, overnight stays, trip movements & missing-learner response, long journeys & hired buses, and linked events/matches/exams & class-attendance days-away suggestions in progress. Stage 1 prototype — app shell, Institution setup, Users & access, Plan & usage, Theme studio, Text & language studio, Audit & privacy, Sync centre, Nexus Assist, Data vault & access, and Notifications; Stage 2 — Install & updates with support diagnostics review and audit history for your own server, support access requests from Nexus, leaving or moving an institution; Stage 3 — Forms & fields, Import data, Admissions with public enquiry form, Academic structure, Timetable, Attendance, Fees, Accounting, Gradebook, Exams, Report cards, Issued documents, Messages & notices, Family portal, Learner portal, Staff portal, Dashboards, Year-end rollover, Learners, Families, role-based portal links, weekly absence cards, and formatted enquiry phone entry; Stage 4 prototype — Curriculum with outcome frameworks, syllabus coverage, and offline lesson-plan drafting, review and delivery, Courses with outlines, progress and offline discussion replies, Content with lesson draft editing, library filtering, item details, online teaching file uploads, opening attached files, accessibility checks, and offline publishing, Assignments with offline drafts and submissions, and Online tests with learner test-taking, offline answers and submission, attempts, and item statistics, and Proctoring review for staff flag and identity decisions, AI tutor and learning paths, Live classes, Early years diary with offline entries, Inclusion support plans with online session and progress recording, Portfolios and media with online media uploads, file opening, portfolio exports and guardian media sharing answers, Early warning with human review of AI risk scores and interventions, Library with catalogue search, copies, private borrowing history, holds, renewals and the circulation desk with offline issuing, Test prep with series ranks, doubts with AI and teacher answers that teachers answer, check and close, weak-topic plans that teachers share and parent reports, Courses & sessions with session packs, pack recording, offline class booking and cancellation, level exams and AI practice feedback, Academics with credit rules, elective registration with registrar decisions, degree audits, theses and AI path advice reviewed by an advisor, Online store with products and coupons that managers publish, archive and switch, orders with demo refunds, subscriptions and affiliates, Surveys with offline answering, hidden small groups and AI theme summaries, and Credentials with issuing, revocation, learner family-visibility controls, templates and a code check; Stage 5 prototype — Accreditation & inspection with evidence linking, human review and self-study report approval, HR & recruitment screens for staff records, onboarding tasks, approved positions and recruitment with online staff, position, onboarding and hiring actions and human AI CV screening decisions, and Staff attendance & leave screens for shifts, daily attendance, offline clock in and out, leave balances and leave requests with applying, cancelling and approval, and Payroll screens for own published payslips with short-lived PDF links, pay run state actions, AI anomaly flag decisions, statutory filings and bank payment file metadata; Stage 6 prototype — Visitors & gate with visitor pre-registration, check-in, check-out, denial, cancellation, offline gate log entries and corrections, and gate restrictions, Emergency & safety with starting, ending and cancelling events, broadcasts from accepted AI drafts, crisis log entries, AI draft decisions, and offline muster marks and child releases, Health centre with clinic visits, sent-home notice times, offline visit and dose recording, allergies, immunisations and incidents, and a medication-only menu entry, Wellbeing & safeguarding read screens, and Sports & athletics read screens; Stage 7 prototype — Group & franchise, Reports & dashboards, Integrations, Marketplace, Website, Mobile apps, Campus servers, Smart campus, Sustainability and Trust centre read screens. Stage 8 includes timetable publication, rooms and bell times, report printing, checked imports and retries, admissions decisions, enrolment and cancellation, learner moves and returns, online family changes and confidential family stationery, invitations for existing guardians and learners, and HR lists by place.)

In **Users & access**, the **Owner** and **Administrator** roles include **Take attendance on an assigned bus**,
**Mark bus attendance for staff confirmation** and **Supervise an assigned attendance reader**.
These permissions alone do not assign anyone to a bus or reader. The duty screens are not available yet.

This guide explains each screen in plain language as it is built. Names of buttons and labels match the default English text in **bold**.

## Signing in (prototype)
1. Open the app to see **Sign in to a demo institution**. A yellow notice (**Demo data. Nothing on this screen is real.**) reminds you that this prototype uses fictional demo data and needs no password.
2. Pick one of the five sample institutions (preschool, K-12 school group, university, Tamil coaching centre, or music academy) and choose a role button such as **Administrator**, **Teacher**, **Parent or guardian**, or **Learner**.
3. The app opens on **Home** using that institution's colours, logo, fonts, terminology, and default language (English, Hindi or Tamil).

## Signing in (real installation)

On a real installation there is no demo picker: choose **Sign in with your institution account**. Your
institution's sign-in page opens (or single sign-on, if your institution set it up); after signing in you come back
to the page you wanted. **Sign out** (top right) ends the session on the server too. If your session expires, the
app shows the sign-in page again.

Developers: start Compose, migrate and seed, run `uv run --project backend nexus-keycloak-dev` (demo users get
`NEXUS_DEMO_USER_PASSWORD` from `backend/.env` and are linked to their database accounts), then
`uv run --project backend nexus-dev` and `pnpm --dir frontend dev:real`, and open `http://127.0.0.1:3100`.
`pnpm --dir frontend e2e:real` runs the same flow (set `NEXUS_E2E_EMAIL` and `NEXUS_E2E_PASSWORD`).

## Home and the menu
- The menu on the side (or opened from the menu button on small screens) shows **Home** and only the modules that are switched on in your institution's plan and allowed for your role.
- Parents find **Family**, and learners **My portal**, as the first card on the start page.
- **Timetable** and **Attendance** open on the class that a class teacher leads. In **Transport**, families start with the stops of their own children.
- Staff see **Needs your attention** on the start page, in the **Staff portal** and on **Dashboards**. It counts the work you may do: for example attendance registers to finish, leave requests, marks past their date, overdue fees or purchase requests. Each line says how much is late and the earliest date, and opens the page with the work. **Urgent** is used only for a late request about personal data and for boarders who are not back in time. The list shows numbers only, never names. Families and learners do not see it.
- Leaders with dashboard access see **Your institution at a glance** on the start page and on **Dashboards**: attendance on the last school day, fees received this month, overdue fees and open applications. Attendance and fees say how they changed. When registers of that day are still open, the figure says how many are missing. **Dashboards** also shows attendance of the last 10 school days and fees of the last six months, with the numbers in a table under each chart. You only see figures of the modules, institutions, campuses or classes your role covers; this also holds for **Totals so far**.
- Teachers see **Your teaching at a glance** on the start page and in the **Staff portal**: lessons today, attendance of their own classes with its trend, work to mark and assessments due in the next 7 days. Only classes and courses with your own name count. Lessons are 0 on a holiday or outside the term.
- People who may manage fees see **Fees at a glance**: fees received today and this month, overdue fees and fees due in the next 7 days, and in the **Staff portal** the last six months. An invoice due today is not overdue yet.
- People who manage transport see **Transport at a glance**: bus trips today, trips on the road, trips running late and trips without someone for attendance. People who work at the gate see **The gate at a glance**: visitors inside, visitors expected today, visitors past their time and children collected today. **Needs your attention** also names trips without someone for attendance and visitors still inside after their time.
- **Choose my numbers** puts up to 8 numbers of your own choice on your home, under **My numbers**. The list shows only numbers your role may open. Turn on **Weekly summary** in the same window to get a message every Monday; **Your week** on the home page then shows each number and how it changed in a week. The message itself shows no numbers. You need a connection to save.
- Leaders with dashboard access use **Dashboards** as their home. For other users, staff see **Staff portal**, including staff who are also guardians. Of the remaining users, guardians see **Family portal** and learners see **Learner portal**.
- **Home** greets you by name and shows a tile for each module you can open. If no modules are available yet for your role, you see **No modules yet**.
- Opening a link to a module that is not in your institution's plan shows **Not in your plan**. Opening a page your role may not use shows **No access**. Unknown addresses show **Page not found**. Each offers **Go to home**.

## Finding a learner or a person in a form
- In a small institution (up to 50 people) every form shows a plain list, with the first learner already chosen where a form needs one.
- In a larger one, start typing a part of the name or the learner number and choose from the list. The full name and the number stand beside each other, because many share a first name. Nobody is chosen for you, so that nothing is saved for the wrong learner.
- Where a form takes several learners, each one you choose appears as a button below the field; choose it again to take the learner out.
- Offline, forms such as **Award points** or **Open visit** offer only the first 50 names in a large institution; finding anyone else needs the internet. Registers, bus lists, trip and hostel roll calls keep their own full lists.

## Long lists
- A table with more than 100 rows turns pages by itself.
- If a list has more than 2,000 entries, a notice says **This list is very long** and how many you see. Use a filter or a search to find the others.
- Fields for a class show the classes of this year. If your institution has classes of other years too, choose one under **Academic year** first. This works on Timetable (also for **Teacher load**), Attendance, Gradebook, Report cards, and the syllabus and lesson plans of Curriculum.
- The list for releasing children in an emergency always holds everybody.

## Switching user, institution, language, or appearance
- **Switch user** (in the top bar) opens a window listing the demo roles for your current institution, with **Current** beside your active role. Pick another role to switch right away, or choose **Switch institution** to return to the sign-in screen.
- **Language** (at the bottom of the menu) lets you pick any language your institution offers. NexusCampus ships in English, Hindi and Tamil.
- Use **Switch to dark theme** / **Switch to light theme** in the top bar to switch between light and dark colours.

## Working offline and signing out
- The sync pill in the top bar shows whether your changes are **Synced**, waiting to sync, or **Offline** (with the last sync time in your institution's time zone).
- Pages that require an internet connection show **Needs a connection** when you are offline.
- Users & access, Theme studio, Text & language studio, Notifications, Learners, Families, Academic structure, Timetable, Fees, Gradebook, Family, My portal, Dashboards, Year-end rollover, Curriculum, Courses, Content, and Online tests show **Last synced …** under their title, so you know how old the data is when you look at it offline.
- **Sign out** returns you to the sign-in screen and clears this device's offline data for your account. If changes are still waiting to sync, sign-out is paused and a notice tells you how many changes need to sync first so nothing is lost.

## Institution setup
Available to administrators from **Institution setup** in the menu (requires an internet connection).

- A new institution starts **in setup**. Staff can enter and try everything, but families get no messages, notices or invoices, and they see no marks, report cards or documents. The card **This institution is in setup** lists what is ready. **Needed** parts (a campus and an academic year that has not ended) must be there first; **Advised** parts can follow later, and **Open** leads to them.
- **Go live** asks once more, and then families start to get messages. Notices and invoices that you entered earlier become visible to them, so remove test data first. Messages that were held back are not sent later. You cannot go back to setup. Afterwards the page shows **Live since** with the date.
- **Launch checklist** (right to manage the institution): sign off **Existing data is in**, **Staff are trained**, **First roll call** and **First billing** when each is finished. The last two need one submitted attendance sheet and one issued invoice. **Take back** undoes a sign-off. If your server reports to Nexus, Nexus sees only how many institutions signed each step and the last day, never a name or a record.
- **Profile** shows the institution's name, type, status, read-only **Data region** (fixed after creation for data residency), and the read-only defaults for its institution type (academic structure, grading scheme, terminology pack, and default modules).
- **Structure** displays the organisation tree from group to institution to campuses. Use **Add campus** or **Edit** beside a campus to add or update its code, name, optional time zone override, and address, then choose **Save**.
- **Locale & formats** lets you choose the default language, supported languages, time zone, currency, country, and weekend days. **Live format preview** immediately shows today's date and time, a sample number, and a sample money amount in your chosen settings before you choose **Save**.
- **Calendar** manages the academic year dates, **Display calendar** (Gregorian, Hijri, Hebrew, or Indian National), **Academic periods** (use **Add period** or the remove button), and **Holidays** (use **Add holiday** or the remove button). Overlapping periods or dates outside the academic year are flagged inline before saving. In a new institution, select **Create the first academic year**. Later, select **New academic year**: it can copy the terms of the latest year, moved to the new dates; holidays are not copied, so add them after you create the year. **Academic year shown** changes the year on the tab. The **First teaching day** card shows when teaching starts at each campus and warns about a week of holidays, a term without a teaching day, or a campus in another time zone; a warning never stops you from saving.

## Users & access
Available from **Users & access** in the menu to administrators and to staff who may see users. Staff see all colleagues, and learners and guardians only of the places their role is for. You can look at cached lists while offline, but every change needs an internet connection.

The **Users** list shows 25 accounts at a time. **Search** finds an account by name or e-mail, **Status** shows for example only locked ones, and **Order** puts the latest sign-in or the longest without a sign-in first.

- **Users** lists accounts with **Name**, **Contact**, **Roles**, **Status**, and **Last sign-in**. Use **Search** and the **Status** filter to narrow the list. Contact details of children are shown as **Restricted** unless you may see restricted personal data or are the child's guardian.
- To give an existing guardian or learner an account, open **Invite user**, choose the **Guardian** or **Learner** role, then choose **Person on record** and **Own records only**. Check the name and email before selecting **Send invitation**. The person needs a current profile and a visible email on record. Guardians also need a current learner link. The institution must be live. The picker uses the first page of the people directory. Check **Invited** accounts to see who has yet to sign in.
- **Invite user** asks for **Full name**, **Email**, **Role**, **Applies to** (for example **Institution**, **Campus**, or **Own records only**) and **Where**, then **Send invitation**. The new account appears as **Invited** and becomes **Active** when the person signs in for the first time with a verified email. An email that already has an account is refused.
- You can give a role only at a place you manage, and only a role whose rights you have yourself. So an administrator of one campus cannot make somebody Owner, or change accounts that also work at another campus. The screen then says **You can only give or change rights that you have yourself, at a place you manage.** Single sign-on can be set only by somebody who manages every institution.
- For a staff role the form also shows **Works here as staff**, already ticked, with **Works at**, **Campus** and **Works here from**. Keep it ticked for everyone who does staff work: without a staff profile a person can sign in but not record anything. It is not shown for guardian and learner roles. You can add staff only at places where you may invite people.
- **Only staff without a staff profile** shows staff accounts that still need one. Open the person and choose **Add staff profile**. The first administrator of a new institution does this once for their own account.
- Choose a user's name to open their roles: each role shows its scope and dates. **Add a role** gives another role from a chosen date, and the remove button takes one away. **Suspend** and **Reactivate** change the account status. You cannot change your own status or remove your own last administrator role.
- **Roles** lists **System** roles (read-only, open with **View**) and **Custom** roles. **New role** and **Edit** open a permission grid grouped by module, where you tick permissions and choose where the role **Can be given for**. Permissions that reveal restricted personal data are marked **Sensitive**.
- **Sessions** lists signed-in devices with sign-in method and last activity. **Sign out** ends one of your own devices; administrators can **Revoke** anyone's session.
- **Single sign-on** edits the identity provider: **Protocol**, name, **Issuer URL** (must start with https://), **Client ID**, **Email domains**, **Provision users with SCIM**, and **Enabled**. The client secret is never shown here; it is kept in the institution's key vault.

## Plan & usage
Available to administrators from **Plan & usage** in the menu. It needs an internet connection.

- **Current plan** shows the plan name, **AI credits per month**, and the **Learner limit** (or **Unlimited**).
- **Modules** lists every module and why you have it: **Core** (always on), **Plan**, **Add-on**, or **Trial** with the date it **Ends**. Use the switch to turn an optional module on or off: a switched-off module disappears from the menu for everyone at once, and its address shows a notice instead of the screen. Core modules cannot be switched off, and modules marked **Not in your plan** cannot be turned on here.
- **Usage** shows a meter per item for this billing period — **Learners**, **Staff**, **Storage**, **AI credits**, **Text messages**, **Emails** — as used against the limit (or **Unlimited**). Meters turn amber from 80 % of the limit and red at 100 %.

## Theme studio
Available to administrators from **Theme studio** in the menu. You can inspect the cached theme while offline, but **Save** requires an internet connection.

- **Colours** edits light and dark mode colour tokens grouped by **Brand**, **Surfaces & borders**, **Text**, **Status**, and **Charts**. Switch between **Light** and **Dark** modes, pick a colour or enter a hex value, and use the reset button beside any changed token to return it to the platform default.
- Changing the primary brand colour offers a **Suggested brand pair** banner with **Apply suggestions** so button text and links automatically pass contrast checks.
- For institutions inside a multi-campus group (such as Riverside), tokens locked by the group appear with a **Locked by group** badge and cannot be edited at the institution level.
- **Typography & spacing** chooses the **Body and UI font**, **Numbers and code font**, **Layout density** (**Compact**, **Comfortable**, or **Spacious**), and **Corner radius** tokens.
- **Assets** configures the **Logo URL** and **Favicon URL** with an inline image preview.
- **Contrast guard** checks every colour pair against WCAG 2.2 AA rules in both light and dark modes. Any failing pair blocks **Save**, displays the current and required ratio, and offers **Use suggestion** to apply a passing colour.
- **Live preview** shows buttons, a card, a table, and a form using your draft theme without changing the rest of the app until you choose **Save**. Saving updates the whole app and increments the **Version** badge.

## Text & language studio
Available to administrators from **Text & language studio** in the menu. You can browse cached texts while offline, but saving, removing, rolling back, or importing overrides requires an internet connection.

- Choose the **Editing language** at the top of the screen to work on any language supported by your institution.
- Under **Messages**, use **Search keys or text** to find wording by key or current text, or tick **Overridden only** to see customised strings.
- Choose **Edit** on any row to open **Edit text override**:
  - **Resolution layers** shows how the final text is built from **Platform**, **Terminology**, **Group**, **Institution**, and **Campus**, marking the winning layer **Active**.
  - Enter custom wording under **Institution override**. Message syntax is checked as you type, and **In-context preview** shows how the text reads with sample values for placeholders. Invalid syntax blocks **Save**.
  - Saving updates the wording across the whole app immediately. Choose **Remove override** to return to the inherited wording.
  - For institutions in a multi-campus group, group-wide overrides appear with **Locked by group** and open read-only via **View**.
  - **Change history** lists every version of an override. Choose **Roll back** beside an older version to restore it.
- Under **Import & export**, choose **Export JSON** to download your institution's overrides for the selected language. To import, pick a file or paste JSON, choose **Preview changes** to see additions, updates, unchanged entries, and any rejected rows with reasons, then choose **Apply valid changes**.

## Audit & privacy
Available to administrators and auditors from **Audit & privacy** in the menu. It needs an internet connection and keeps nothing on the device.

- **Audit log** lists who did what and when (in the institution's time zone). Filter by **Action**, **Actor**, **From** and **To**, and page through the results. Choose an action to see which fields changed — only field names are recorded, never the values; restricted fields are marked **Sensitive**. Actions done by provider staff under an approved access grant are highlighted with the grant id.
- **Check this page** verifies that the events on the current page are linked and unbroken (clear the filters first). A broken link is reported with its row number.
- **Consents** lists each person's consent per purpose (for example **AI features** or **Photos and media**), its status, who gave it (a guardian for children), how, and when. Filter by **Purpose** and **Status**.
- **Data requests** lists access, correction, deletion and export requests with their due dates; open requests past their deadline show **Overdue**. Open a request to **Start work**, then **Mark completed** or **Reject** with a reason.
- **Compliance** shows the privacy rules that apply to your institution: deadline for data requests, the age under which someone counts as a minor, whether guardians must consent to AI and to photos and media, and the default retention period.

## Sync centre
Available to everyone from **Sync centre** in the menu, also offline.

- **This device** shows whether this device is synced, what is **Waiting to send** (only the kind of change, never its content), and how often each was tried. Choose **Sync now** to send it when online; while offline the changes stay safely on the device. If a change conflicts with the server, choose **Keep mine** to send it again or **Keep the server's** to drop it.
- **Devices** (staff who manage devices) lists the institution's devices with their owner, last sync, and how many changes are waiting, in conflict, or lost. **Revoke & wipe** asks for a remote wipe after a warning about the changes that will be lost; wiping the device you are using asks you to confirm twice. The device shows **Wipe pending** until it next connects.
- **Conflicts** lists changes the server could not merge. Show **Open** or **Resolved** ones and resolve with **Keep server**, **Keep device**, or **Merged**.
- Known limit: in this prototype the wipe itself is not run on the device yet — the request is recorded and shown as **Wipe pending**.

## Nexus Assist and AI settings
Where your institution has AI on, the sparkle button at the top of the screen opens **Nexus Assist**. It is hidden where AI is off or not in your plan, and on screens AI may never read (such as the data vault).

- Type **Your question** and choose **Ask**. Every answer is marked **AI-generated**, lists its numbered **Sources** (choose one to open that screen), and shows the answer quality and the credits used. Use the thumbs to note whether it helped. If nothing in your records answers the question, Assist says so and uses no credits.
- When Assist cannot answer, it says why and what to do next: AI is **switched off**, it is **not in your plan**, you are **offline**, **AI credits have run out**, or — for a child — **a guardian's consent is needed**. Everything else keeps working.
- Administrators open **AI settings** from the menu to switch Assist on or off, choose where it may help, pick the **Default answer quality**, and follow the **AI credits this month**. Health records and the data vault can never be opened to AI; safeguarding needs its own switch after a privacy impact assessment. Personal data is always redacted, and children always need a guardian's consent.

## Data vault & access
Available to the institution's owners and administrators from **Data vault & access** in the menu. It needs an internet connection, keeps nothing on the device, and is never shown to Nexus Assist.

- Requests reach you through your institution's own server: Nexus never connects in and can never approve a request
  itself. When you decide, only the decision (approved, denied, ended) and its time go back to Nexus — never your data.
- **Access requests** lists requests from Nexus support staff, newest waiting ones first, with a count on the tab. Each shows who asked, why, which areas, **Read only** or **Read and edit**, and for how long (at most 72 hours). Only an owner can decide: **Approve…** lets you keep or narrow the areas, access and hours — never widen them — and you must tick that you understand staff will see the data until the shown end time. **Deny** needs a reason.
- **Grants** shows each approved access with its start and end, a countdown while active, and **Revoke now** to end it early. **What they did** lists every action staff took under that grant.
- **Keys** shows which encryption keys protect your data, who holds them, and their status — never the keys themselves. When an institution leaves, its keys are destroyed so the data can never be read again.
- **Emergency access** lists any emergency access by Nexus, approved by two people, with when it happened, when you were told, and the report.

## When your institution leaves or moves
Done by Nexus staff with your institution's owner, never by one person alone.

- **Frozen:** first your institution is frozen. Everyone can still sign in and read everything, but nothing can be
  changed. A change you try to save is refused and a banner at the top of the screen shows **This institution is frozen**
  — **It is being moved or is leaving NexusCampus. You can still sign in and read everything, but changes are not saved.**
- **Your export:** a complete copy of your data is made on your institution's server, locked with a key only you (or
  your new server) hold. It never passes through Nexus.
- **Leaving:** after you confirm you received the file, two different Nexus staff members must approve before your
  encryption keys are destroyed; from then on the old copy can never be read again. You receive a signed
  **Key-destruction certificate** that anyone can check without asking us.
- **Moving** (to another region, to your own servers, or back to the cloud): your export is loaded into the new place
  and checked against your activity log before you switch over; the old copy is then destroyed the same way.

## Notifications
Available to everyone from **Notifications** in the menu.

- **My preferences** lets you choose how you hear from the institution — **Email**, **Text message**, **WhatsApp**, **Phone notification**, or **In the app** — and set **Quiet hours** in the institution's time zone. Channels your institution has not set up are shown but cannot be switched on. You can change preferences offline: they are saved on this device and sync when you are back online.
- Administrators also see **Templates**: each message by event, channel and language, with an on/off switch. **Edit** opens the message: pick a **Language** or **Add a language…**, change the **Subject** (email) and **Message**, and see a **Preview with sample values**. A message with broken syntax cannot be saved.
- **Delivery log** shows what was sent to whom, by which channel, and whether it arrived, with the reason for anything that failed or was not sent. Filter by **Status** and **Channel**.

## Forms and fields

Open **Forms & fields** in the demo menu. Under **Fields**, choose a **Record type** to see its fields in order. Each card shows the field type and whether it is **Required** or **Optional**. Sensitive fields also carry a **Sensitive** badge. Older fields that have been archived appear under **Archived**.

If you manage configuration, choose **Add custom field**. Pick the record type, enter a unique **Field key**, and give the field a label in the institution’s default language. You can add labels in the other supported languages. For **Single choice** or **Multiple choice**, use **Add option** and enter a distinct option key and a label for each choice. For **Number**, you can set a **Minimum** and **Maximum**. Choose **Save** to see the new field in its record type.

**Forms** shows how many fields each form contains. **Workflows & numbering** shows the number of steps in each approval workflow and the numbering patterns used by the institution. Cached lists remain available offline with **Last synced** under the heading. Adding a field requires a connection. **Ask Assist** is available online when your institution has enabled Assist and you have access to it.

## Importing data
Available to administrators from **Import data** in the menu. It requires an internet connection; opening it while offline shows **Needs a connection**.

- The list shows past import jobs with the file name, record type, status badge, valid/error/total row counts, and creation time in your institution's time zone. Choose a job to open its details (choose **Back to imports** to return).
- A job view shows **Job summary** (status, counts, and **Rollback available until** for **Completed** imports), **Column mappings** (each source column, target field or **Skipped**, and transform), and **Dry-run issues** (row number, column name, **Error** or **Warning**, and issue description — cell values are never shown).
- Staff allowed to manage imports see **New import** to pick a **Record type** and a `.csv` or `.xlsx` **Spreadsheet file**, then choose **Register import**. Unsupported file types are rejected inline. Registration records the type, file name and format.
- Open your registered job, select the same file under **Check a file** and choose **Match columns** to upload it to your installation. Use UTF-8 CSV or one Excel sheet with unique column headings, at most 1,000 data rows, 64 columns and 1.5 MB. Enter dates as text in YYYY-MM-DD format, phones with a country prefix, and identifiers as text. Remove formulas and blank rows first. Keep private details out of headings and file names.
- Match each required field once. Choose **Skipped** for unused columns. For class groups choose **Enrolments**. **Check rows** saves the mapping, totals and first issue per invalid row. The first data row is row 2. Checks cover field formats, missing values and duplicate keys in the file. This first check leaves records unchanged.
- Save classes and staff before learners, then guardians. Classes use the programme code and academic year in your institution. Staff need an active staff profile with a matching email and start in onboarding. A learner’s class code must match the admission year. Use the original learner number for guardians. Imported guardians have no pickup rights or parental responsibility by default. Review their relationship in Families.
- Select the same file again and choose **Check linked records**. You need management access to the destination. Existing records are never overwritten. Before saving, choose **Download rejected rows (CSV)** and keep it private. Only mapped columns are included. Check phone prefixes and leading zeros in a text editor. Correct the rejected rows and register that CSV separately. Choose **Save new records** to commit the accepted rows once. There is no batch undo. Marks and opening balances support file checks only.
- Import **Fee balances** after the learners and the fee heads. Each row becomes one open invoice in **Fees** with its **Invoice number** of the old system, a **Fee head code** and a **Due date**. Enter what is still owed in the smallest unit, for example 150050 for ₹1,500.50. A learner may have several rows. Staff need permission to manage fees for the whole institution.
- Use **Compare with the old system** before you invite families. Select the **Academic year**, then type the old class sizes and open balances, or choose a CSV file with the columns `classCode`, `learners`, `currency` and `balanceMinor`. Every difference is marked. What a learner in two classes owes counts in the first class only. The old totals stay in your browser and are not saved. Balances appear only when you may see fees for the institution.
- When Nexus Assist is switched on for your institution and you are online, **Ask Assist** opens **Nexus Assist** from the page header.

## Admissions

For a walk-in, open **Admissions**, choose **Add enquiry** and select **Walk-in**. With a connection, use **Create application**, select the enquiry and enter the number, birth date, program and year. Select the published application form or name the first one. The basic form records the application number and birth date. Review an existing record if the name and birth date match.

In **Applications**, use **Add to waitlist** or **Make offer**. Choose a class and the last valid day. In **Offers & waitlist**, record acceptance or refusal. **Close expired offer** returns the application to review. The lists use the loaded page.

While online, choose **Enrol learner** on an accepted offer. Check the applicant and class, enter the **Learner number** and **Start date**, and verify the documents on the existing application. Confirm and **Save**. This requires permission to manage both admissions and learners.

For a correction, review related invoices in **Fees** before you choose **Cancel place**. Confirm and **Save** to release the seat. Cancellation leaves invoices unchanged. For an enrolled learner it closes only the original placement and requires learner management access. If the learner changed class, check their current record first. Review the queue in **Offers & waitlist** and use **Make offer** for the next eligible applicant.

Open **Admissions** to follow an enquiry through the admissions process. Your role determines whether you can view the records and add enquiries.

- In **Enquiries**, use **Filter by status** to narrow the list. Choose a learner’s name to open their contact phone or email. Lost enquiries show the recorded reason.
- To record an enquiry, select **Add enquiry**, enter the learner and contact names, and provide an email address or a phone number with its country code, for example +91 98765 43210. Phone numbers can include spaces, dashes, dots or parentheses. Choose the source and, if known, the campus, program and follow-up date. Select **Save** to add the enquiry with status **New**.
- **Public enquiry form:** staff allowed to manage admissions can select **Copy public form link** on **Enquiries** to copy their institution's public enquiry address. Families who open that link do not need to sign in. The page opens in the institution's default language (for example Hindi or Tamil); when the institution supports more than one language, a **Language** selector at the top lets families switch languages without losing what they have typed, and their choice is remembered on that device. Before the form loads (or when a link is not found or opened offline), the page uses the browser's language if supported and otherwise English. Families see the institution's name, fill in **Learner name**, **Contact name**, a **Contact phone** or **Contact email**, optional **Program** and **Campus**, tick the consent box naming the institution, and choose **Send enquiry**. Sending requires a connection (**Needs a connection** appears when offline). Submitted enquiries appear under **Enquiries** with status **New**, source **Public form**, and no assignee.
- **Applications** shows each application number, program, status and submission date. The applicant’s name appears when your directory access allows it.
- **Offers & waitlist** shows offers with their class group, status and expiry date. The waitlist shows applications in position order.
- While offline, you can read previously loaded records and see **Last synced**. Adding an enquiry requires a connection. When available, **Ask Assist** opens the helper. Staff make admissions decisions.

Enquiries and applications show 25 at a time; turn pages below them. Whoever takes admissions can choose among the admission forms without access to **Forms & fields**.

## Learners and families
Available from **Learners** and **Families** in the menu. Administrators and teachers see the learners and households of the places their role is for: the group, institution, campus or class. The same holds for **Admissions**, **Attendance** and **Fees**. Parents/guardians and learners see only their own family. Cached lists and opened profiles stay readable offline, showing **Last synced …** under the heading. If your role has no access, the screen shows **No access**.

- **Learners** lists each learner with their name (or learner number only when directory details are hidden), learner number, and status badge. The list shows 25 learners at a time; turn pages below it. Use **Search learners** to find someone by any part of the name or learner number, in any order. **Class** shows who is in a class now, **Status** for example only those who left, and **Order** sorts by name, number or newest first. Offline you see the pages you opened before; a search needs the internet. Choose a learner to open their profile (choose **Back to learners** to return). Opening a learner outside your access shows **Learner not found**.
- A learner profile shows **Details** (learner number, admission date, and any contact details your role may view), **Enrolments** (class group, program, year level, roll number, and dates), **Documents** (file name, type, upload date, and **Verified** / **Unverified** status, with no file downloads), and **Guardians** with their pickup rights.
- Online, open the learner’s profile. **Change class** moves a learner to another class in the same program and year. The old placement ends the day before the new one starts. The new class must have space.
- **Start leave** keeps the seat. Use **End leave** to resume. **Withdraw learner** ends all active placements on the last day you enter. To bring the same learner back, use **Readmit learner** and choose a class and a date after that last day. These changes take effect when saved. Future dates are unavailable.
- **Add learner** (administrators, online only) asks for the name, date of birth, learner number and admission date, and optionally a class group with the first day and roll number. When a learner with the same name and date of birth is on record, the form shows them as links. Open the record to check, or tick **This is another person** and add the learner.
- On a profile, **Edit** changes the name, contact details, campus, learner number and admission date. If your role may not see the private details of a child, the form says so and leaves them as they are. **Enrol in a class** puts the learner in a class group from a day on; from that day the learner is on the attendance roll of that class.
- **Health flags** and **Additional details** appear only with the fields your role is allowed to see; restricted health flags and sensitive fields are hidden from teachers (except for their own family) and omitted rather than shown as empty.
- **Families** lists each household with its name, home address (when returned), **Members**, and — for each learner — their **Guardians** and **Authorised pickups** (name, relationship, phone number, and valid dates).
- **Families** shows 10 families at a time; turn pages below the list. **Search families** finds one by any part of the family's name or the name of a member. A search, or a page not opened before, needs the internet.
- With permission and a connection, choose **Add family**, name the household and select at least one learner. Use **Edit** to change its members, address or language. Household membership alone gives nobody access.
- Under a learner, choose **Add guardian**. Select an existing adult or enter a new one. Check any matching contact before confirming a different person. Set the relationship, responsibilities, contact order, pickup right and dates. **No emergency contact** means no current unrestricted guardian has a visible phone number.
- While online, choose **Print contact list** under a learner for current guardian phone numbers in contact order. **Print pickup cards** prepares a separate dated card for each eligible person. The print preview shows the institution’s letterhead and a **Confidential** marking. Choose A4 and switch off browser headers and footers. To keep a private PDF, select the PDF destination in the print dialog and store it securely. Cards do not contain phone numbers or court notes. Check identity and live permissions before releasing a learner. A printed card alone is insufficient. Only family managers can prepare these papers. Keep them secure and discard outdated copies.
- Use **Add pickup person** for someone else who can collect the learner. Choose **End** to set the last day a guardian or pickup person is authorised. That day counts. Add a new link if a guardian returns after the end date.
- Only staff with restricted access can use **Lift restriction**. Record the verified evidence and choose the new pickup right. Ending a link leaves its restriction in force.
- Guardian pickup rights appear as **Pickup allowed**, **Pickup not allowed**, or the **Court restricted** warning badge. The **Court order note** appears only for roles allowed to see restricted family details; teachers and guardians still see the **Court restricted** badge without the note.

## Academic structure
Available from **Academic structure** in the menu to administrators, teachers, parents/guardians, and learners. Cached lists stay readable offline (showing **Last synced …** under the heading), while every change requires an internet connection.

- **Programs & classes** lists each program (with its type and code), its year levels in order, and the class groups in each year level (code, type, and capacity). Batches not linked to a year level appear under **No year level**.
- Administrators see **Add class group** to create a class group by picking **Program**, **Academic year**, optional **Year level** and **Campus**, **Type**, **Code**, **Name**, and optional **Capacity**, then choosing **Create class group**. A duplicate code in the same academic year is refused. While offline, **Add class group** is disabled with **You are offline**.
- **Edit** on a class group changes its **Name**, **Code**, **Type**, **Year level**, **Campus**, **Capacity** and **Homeroom teacher**. The year level stays once learners are in the class group.
- **Copy to another year** copies class groups into another academic year, which you add first in **Institution setup**. Choose **From year** and **To year**, clear the class groups you do not need, and keep **Copy the subjects too** to copy what each class learns. Learners and teachers are not copied. When there are several academic years, filter the list by **Academic year**.
- **Starting from empty:** administrators choose **Use a starter template** to add programs, year levels and subjects that suit the type of institution. Every row is ticked; clear those you do not need. Rows marked **Already there** are left alone. Names are saved in the language you are using, and you can change them later.
- **Add program** creates a program with its **Name**, **Code**, **Type**, **Duration in years** and **Year levels, in order**. Use the arrows to change the order, which decides where learners move at year end. **Edit** on a program changes the same fields. A year level that classes, learners, applications or fees use cannot be removed. Clear **In use** to stop offering a program for new classes; its records stay.
- On **Subjects**, **Add subject** and **Edit** set the **Name**, **Code**, **Type**, **Credits** and **In use**. A code can be used only once in an institution, for programs and for subjects.
- **Subjects** lists the institution's subjects (name, code, type, and credits where used) and **Subject offerings**, which can be filtered by **Academic year** (or **All academic years**) and **Class group**. Both this list and the class groups open on the running academic year; choose another one, or **All academic years**, above the list.
- Administrators choose **Add subjects to a class** to give a class group its subjects: tick each subject and choose its teacher and periods a week. The number beside a teacher is what they already teach that year. **Edit** changes the **Teachers** (up to 10), the **Part of the year** and the **Periods a week**. **Remove** takes a subject from the class; a subject that is in use in the timetable, marks, courses or plans stays. **No teacher yet** marks a subject without a teacher.
- When Nexus Assist is switched on for your institution and you are online, **Ask Assist** opens **Nexus Assist** from the page header.

## Timetable
Available from **Timetable** in the menu to administrators, teachers, parents/guardians, and learners. Cached schedules, rooms, bell schedules, and teacher load stay readable offline (showing **Last synced …** under the heading), while adding a slot requires an internet connection.

- **Week** lets you pick a **Class group** to see its weekly schedule (a weekday-by-time grid on larger screens, and one card list per weekday on small screens). Each slot shows the subject name, start and end time, and room code (or **No room**). Parents/guardians and learners see only their own family's class groups.
- Administrators see **Add slot** to open **Add timetable slot** and pick a **Subject offering**, **Weekday**, **Start time**, **End time**, optional **Room**, **Teachers**, and **Effective from** date, then choose **Add slot**. Room, teacher, and class group clashes are checked automatically and reported on the clashing field. While offline, **Add slot** is disabled with **You are offline**.
- In **Rooms & bells**, timetable managers can select an **Institution** while online. Choose **Add room**, enter a unique code, name and type, then choose a campus and capacity if needed. Capacity is between 1 and 5,000.
- Choose **Add bell schedule** and name the day. Enter a code, name and start and end times for each period. Use **Add period** for up to 20 periods. Mark recesses as **Break**. Include at least one teaching period, use different codes and keep times in order without overlap. Choose **Save**.
- Select **Use bell times** when adding a slot to copy a teaching period’s times. New slots appear in **Draft** for timetable managers. Review every listed slot for the selected class before choosing **Publish timetable**. A room, teacher or class clash stops the save. Refresh if another manager changed the draft. Only published slots appear for families.
- Staff can select a class, teacher or room and choose **Print published timetable**. Printing requires a connection and uses the latest published slots within your access. The weekly view uses dated recurring slots.
- **Rooms & bells** lists each room (name, code, type, capacity or **—**, and **Inactive** when out of service) alongside the institution's **Bell schedules** (period labels, start and end times, and **Break** badges).
- **Teacher load** is shown to staff only and displays each teacher's weekly periods, weekly minutes, maximum weekly period limit (or **No limit**), and an **Overloaded** badge when over the limit. Staff who cannot view the full directory see numbered staff labels for colleagues.
- When Nexus Assist is switched on for your institution and you are online, **Ask Assist** opens **Nexus Assist** from the page header.

## Taking attendance

While online, choose a **Class group** and **New session**. Pick a **Session date** with enrolled learners and leave the daily option or choose a published period for that day. Save once per class, date and period.

1. Open **Attendance**, choose a **Class group**, then select a date under **Attendance sessions**. The newest 18 sessions appear first; **Show older sessions** shows more.
2. In an **Open** session, choose **Present**, **Absent**, **Late**, or **Excused** beside a learner. For **Late**, enter **Minutes late** (1–600). Add a **Note (optional)** if needed, then select **Save**. To record everyone as present, choose **Mark all present**.
3. To correct a mark, choose the new status and select **Save**. The roll call shows the most recent mark for each learner.
4. Sync every device and check that everyone has a mark. Choose **Submit roll call** to stop edits, then **Lock session** to finalise. Both steps need a connection. Marks still queued on other devices will be rejected after submission.

If you may decide learner leave, **Learner leave** on the same page lists the waiting requests: choose **Show leave requests**, then **Approve** or **Reject**. A decision cannot be changed, and you cannot decide on your own child. **Check days away** in the roll call shows learners on approved leave and on a school trip; you still mark them yourself.

To print or download attendance, stay online, choose the **Class group** and go to **Attendance papers**. Pick a **Paper**: **Monthly register**, **Learner card** or **Shortage list** (learners below the percentage you enter). Pick the **Month**, then **Print or save as PDF** or **Download Excel**. Only submitted or locked sessions count; present, late and remote count as attended. The paper says how many sessions are still open. Notes are never included. You need the right to see learners.

Open the session while connected to make its roster available offline. Offline marks show **Waiting to sync**. They sync when the connection returns with **Attendance** open. **Last synced** shows when the session list was last refreshed.

Staff with viewing access can read attendance. Marking requires marking permission. **Submitted** and **Locked** sessions are read-only.

## Fees
Available from **Fees** in the menu to fee administrators, parents/guardians, and learners. Staff without fee access see **No access**. Cached invoices and payments stay readable offline (showing **Last synced …** under the heading), and manual receipts can be recorded offline and synced when the connection returns.

- **Invoices** lists each invoice with its invoice number, learner name (when directory details are available), due date, **Total**, **Paid**, **Balance**, and status badge (**Draft**, **Issued**, **Part paid**, **Paid**, **Void**, or **Written off**). The newest come first, 25 on a page. Use **Filter by status** to narrow the list, also to those **Still to pay** or **Overdue**; staff can choose a **Learner** too. Choose any invoice to **Show lines** and inspect its line items. Parents/guardians and learners see only their own family's invoices.
- **Payments** lists recorded receipts, the newest first, with the receipt number, amount, payment method, received date and time in your institution's time zone, and status badge. Parents/guardians and learners see only payments for their own family's invoices.
- **Plans & refunds** is shown only to staff who may view fees. It lists **Fee heads**, **Fee plans** (lines and instalments), **Concessions** (learner, type, mode, value, and dates), and **Refunds** (amount and status). Personal reasons on concessions and refunds are never shown here.
- Staff who manage fees for the whole institution also set them up here, while online:
  - **Add fee head** needs a **Name**, a **Code** that is free in the institution, and a **Tax rate (%)**. Clear **In use** to keep a head out of new plans; plans that already have it keep it.
  - **Add fee plan** needs a **Name**, **Currency** and **Academic year**, and can be for one **Program** and **Year level**. Add each **Fee head** with its **Amount**, then the **Instalments** with a **Due date** and a **Share (%)**. The due dates go in order and the shares together make 100%. Changing a plan never changes invoices that already exist.
  - **Give concession** gives one learner a percentage or a fixed amount off a plan, from a **First day** to an optional **Last day**. A fixed amount is at most the plan total. A learner has each type of concession once for the same days. The **Reason** is kept encrypted. **End** sets the last day; it cannot move later afterwards.
- The same staff work with invoices and refunds, while online:
  - **Create invoices** under **Invoices**: choose a **Fee plan**, an **Instalment** and a class or one learner, then **Preview**. You see each learner's amount, discount and tax. Learners marked **Already invoiced** get no second invoice. **Create invoices** saves exactly what you saw; if something changed meanwhile, preview again. An invoice is due on the instalment's date, or today when that date is past.
  - **Make void** inside an open invoice takes back one that has no payment. It stays in the list, and the instalment can be invoiced again.
  - **Request refund** on a received payment asks for an **Amount**, at most what is left of the payment, and a **Reason**, which is kept encrypted. Under **Plans & refunds**, **Approve** or **Reject** it, and choose **Mark as paid** after the money was paid back. Invoices do not change.
- **Print receipt** on a received payment prints it on A4. Parents/guardians and learners can print the receipts of their own family.
- Staff allowed to manage fees see **Record payment** to record a **Cash**, **Cheque**, or **Bank transfer** receipt against one or more open (**Issued** or **Part paid**) invoices for one learner, then choose **Record receipt**. When many learners have open invoices, type a name first; the oldest debt is ticked for you. An amount above the selected remaining balance is refused inline. While offline, a recorded receipt stays queued as **Waiting to sync** on the invoice and under **Payments**, and syncs once when the connection returns with **Fees** open. Online card and UPI payments are not captured here.
- When Nexus Assist is switched on for your institution and you are online, **Ask Assist** opens **Nexus Assist** from the page header.

## Accounting

The **Accounting** menu item is available to staff with permission to see the institution's accounting records. The **Accounts** tab shows each account's code, name and type. An indented account belongs to the account above it. **Inactive** accounts can still appear in the journal and on budgets.

- Choose **Journal** to see entries in order of their posting date, newest first, 25 on a page. Select an entry's reference to see which accounts it debited and credited.
- To post a journal entry, choose **Post entry** in **Journal**. If you have more than one institution, select the one whose accounts you need. Enter the **Posting date**, **Reference** and **Currency**. Use **Add line** to include more accounts. Enter an amount in either the **Debit** or **Credit** column of each line using the currency's usual units. Use **Post** when the totals match. The date and currency default to your institution’s local date and currency. Only staff with permission to manage accounting can post an entry.
- Staff who manage accounting for the whole institution set up the books, while online:
  - **Add account** under **Accounts** needs an **Account code** of 3 to 10 digits, a **Name** and a **Type**. It can belong under another account of the same type. The type stays once the account is used.
  - **Add financial year** under **Financial years** needs a **Name**, a **First day** and a **Last day**. Years must not overlap. Once a year exists, entries need a date in an open year.
  - **Opening balances** records what each account holds on the first day, once per currency. Debit and credit must be equal. Correct them later with a journal entry.
  - **Close year** works after the last day, once the next year exists and earlier years are closed. It shows income, expense, the result and the balances, and how many invoices and refunds are still open. Choose the equity **Account for the result**. The balances become the opening balances of the next year, or must equal the ones it has. You cannot undo this, and the closed year takes no more entries.
- Choose **Budgets** to see each budget's status, currency, amounts by account, and total.
- When offline, read your cached records and check **Last synced** for the last update. Posting requires a connection. The **Ask Assist** button appears when the institution's AI is enabled, your role permits it, and you have a connection.

## Entering marks

1. Open **Gradebook**, choose a **Class group**, then select an assessment under **Assessments**. Each assessment shows its kind, maximum marks, weight, due date, and status.
2. On an **Open** or **Marking** assessment, open the **Mark sheet** and enter **Marks** in 0.5 steps from 0 up to the maximum (the **Percent** updates as you type). If a learner missed the assessment, tick **Absent** to clear and disable the marks field and any rubric choices.
3. When the assessment uses a rubric, pick a level for each criterion under **Rubric scores** for every learner who is not absent. Add a **Remark (optional)** if needed, then select **Save** on that row.

Open the assessment while connected so its roster is cached offline. Entries saved offline show **Waiting to sync** and upload automatically when the connection returns with **Gradebook** open. **Last synced** shows when the assessment list was last refreshed.

Staff with permission to view assessments and marks can open **Gradebook**. Entering or changing marks requires mark-entry permission, and **Draft**, **Moderated**, and **Published** assessments are read-only. Parents, guardians, and learners do not see **Gradebook**.

### Setting up assessments, grades and weights

These steps need a connection.

1. **Add assessment**: choose the subject, name, type, maximum marks and weight; the due date and rubric are optional. It starts as a **Draft**. Select it in the list to edit it or take it to its next step.
2. The steps are **Open for marks**, **Start marking**, **Moderate and lock marks** and **Publish to families**. Moderating needs a mark or an absence for every learner. Staff who manage the academic structure moderate, publish and take these two steps back; teachers do the others. Once marks exist, an assessment cannot return to draft, and its rubric stays.
3. **Change weights**: choose the subject and a grading scheme, enter the new weights and select **Show the effect**. Every learner's result appears as it is now and as it would be. **Save** is possible only after this. If marks change in between, show the effect again.
4. **Grading schemes** (for staff who manage the academic structure): give each grade the percentage it starts from. It applies up to the next higher grade, and one grade starts at 0.

A result is the weighted average of the assessments that are not drafts. An absence counts as 0. A missing mark does not count and the result shows as **incomplete**. Work that was due before a learner joined the class is left out.

### Mark sheets and result sheets

Under **Marksheets and results**, choose a **Paper**, then **Print or save as PDF** or **Download Excel**. This needs a connection and permission to view marks and learners.

- **Blank mark sheet**: the learners of the class with empty columns for marks, absences and remarks. Drafts are possible too.
- **Marksheet of a subject**: every assessment of the subject and the result. **AB** is absent, **NM** is not marked and **NE** means the learner was not yet in the class. A zero is shown as 0.
- **Class result sheet**: the result of each learner in each subject. There is no total over subjects and no rank. An asterisk (*) marks an incomplete result.

The paper says when marks can still change. Remarks are never printed.

## Exams

Open **Exams** to check exam arrangements. The page opens on the exam that is running, else the next one; choose another under **Exam**, the newest first. **Last synced** shows when the hall ticket list was last updated. Lists you have already opened remain available offline.

- In **Schedule**, staff choose an **Exam** to see its dates and status. **Exam papers** lists each subject, date, start and end times, rooms, and maximum marks.
- In **Seating**, choose an **Exam** and a **Paper** to see the seats grouped by room. Each seat shows the learner’s name when available, or their learner number.
- Staff with permission to manage exams can choose **Generate seating plan** and confirm the replacement. It fills the assigned rooms in order for learners enrolled on the paper date. If the rooms have too few seats, the existing assignments stay in place. Generation is available for **Planned** and **Scheduled** exams and shows **Needs a connection** when offline.
- **Set up an exam** (right to manage exams for the whole institution): **Add exam** asks for the **Academic year**, **Name**, **First day** and **Last day**. **Add exam paper** adds a **Subject** of a **Class** with its **Date**, times, **Rooms** and **Maximum marks**. Exam and papers can change only while the exam is **Planned**. Changing a paper removes its seating plan; generate it again in **Seating**.
- **Check before it is final:** each paper shows **Ready** or what is missing: rooms, a seat for each learner, a room used twice, or a learner with two papers at the same time. Approved extra time is counted: the paper then says until when rooms and invigilators are needed, never who has the extra time.
- **Make the schedule final** works when every paper is ready. Then **Issue hall tickets** gives a ticket to each learner who has none, and **Start the exam**, **Finish the exam** and **Mark results as published** move the exam on. Each step can go back.
- **Exam papers to print** makes **Hall tickets**, a **Seating chart** or an **Exam attendance sheet** with room to sign. Choose **Print or save as PDF** or **Download Excel**. Revoked tickets are not printed. Setup and printing need a connection.
- **Revoke** in **Hall tickets & re-evaluation** makes a ticket invalid; **Restore** makes it valid again.
- **Hall tickets & re-evaluation** shows ticket numbers, issue dates and **Revoked** tickets, plus original marks, revised marks when available, and each request’s status, the newest first and 25 to a page. Staff can choose one **Learner**. Parents, guardians and learners see only their own family records, with the name of the exam; family requests use the label **Paper**.

## Report cards

Open **Report cards** and select a card to see subject grades, marks and remarks. The newest cards stand first; the list of the whole school shows 25 to a page. A dash means a mark has not been recorded. **Back to report cards** returns to the list.

- **Make report cards** (right to publish report cards) asks for the **Class group**, the **Term** or **Whole year**, and the **Grading scheme**. **Check the class** shows for each learner a **New card**, a changed draft, a replacement of the published card with the old and new grade, **No change** or **Waits for marks**. Clear the box of a learner to leave them out, then choose **Make cards**. All assessments of the term must be moderated or published in **Gradebook** first.
- A draft can have remarks: **Write remarks** on the card. An approved card can go **Back to draft**.
- Choose a **Class group** to approve all drafts or publish all approved cards in one step. When a mark changes after publication, make the cards again: families keep the old card until you publish the new one; the old one then shows **Replaced** to staff.
- **Report card** and **Transcript** each have **Print or save as PDF** and **Download Excel**. A transcript lists all published results of a learner, without remarks. Guardians and learners can print their own published cards.
- Staff can filter by **Class group** and **Learner**. Staff with publishing permission can select **Approve** on a draft, **Publish** on an approved card, or **Withdraw** on a published card. Confirm the action in the dialog. Withdrawal is final.
- Guardians and learners see their own family's **Published** cards. Guardians with more than one child can choose a **Learner**. Withdrawing a card removes it from the family's list when it next syncs.
- Previously loaded cards are readable offline. **Last synced** shows when the list was last refreshed. Status changes require a connection.
- **Ask Assist** is available online when your institution enables AI and your role allows it.

## Issued documents

Open **Issued documents** to check certificates and letters issued by your institution. Each row shows the document kind, document number, issue date, learner name (or **Staff letter** when not linked to a learner), and a **Revoked** badge when revoked. Select a row to open its **Document number**, **Issued on** date, **Verification code**, and **Signatures** count and signing methods. Choose **Back to issued documents** to return to the list.

- **Issue certificate** (right to issue documents) asks for the **Learner**, the **Document kind** (bonafide, study, character, transfer, completion or fee), the **Academic year** and an optional **Purpose**. Character and transfer certificates need the **Conduct**, a transfer certificate also the **Reason for leaving**. The learner must have left before a transfer certificate, and can have only one valid one. A fee certificate shows what was paid in the year less refunds.
- **Print or save as PDF** on a certificate always gives the same facts as on its issue day. To correct a mistake, revoke it and issue a new one. Documents that were not made here have no print button. Guardians and learners can print their own certificates.
- **Print ID cards** makes bank-card size cards for a **class group**, **one learner** or **staff**, with a space for the photo.
- Staff with permission to view issued documents can filter by **Learner** (**All learners** by default) and **Document kind** (**All kinds** by default), and see the **Revocation reason** on revoked documents.
- Staff with permission to issue documents can choose **Revoke** on an active document, enter a **Revocation reason** (required, up to 300 characters), and confirm with **Revoke document**. Public verification then shows the document as invalid, and revocation cannot be undone.
- Parents, guardians, and learners see only their own family's issued documents, never staff letters and never the revocation reason. Guardians with more than one child can filter by **Learner**. Staff without permission see **No access**.
- Previously loaded documents remain readable offline and **Last synced** shows when the list was last updated. **Revoke** is disabled offline with **You are offline**.

## Messages and notices

Open **Messages & notices** from the menu to read message threads, check notices, and view meeting bookings. Only the tabs allowed for your role appear (**Messages**, **Notices**, and **Meetings**); roles with none of these permissions see **No access**. Previously loaded lists and opened threads remain readable offline, and **Last synced** shows when your thread list was last updated.

- **Messages** lists the threads you take part in, newest first, showing the subject, kind (**Direct message**, **Class group**, **Staff group**, or **Broadcast**), last message date, and an **Archived** badge when replies are closed. Select a thread to read messages oldest first (**You** marks your own messages, **Edited** marks edited messages, and **Member** appears when another participant's name is unavailable). Choose **Back to messages** to return to the list.
- When your role allows sending messages on an active thread, enter a **Reply** (required, up to 4,000 characters) and choose **Send reply**. Replies sent while offline appear at the end of the thread with a **Waiting to send** badge and send once when your connection returns with **Messages & notices** open; a reply that could not be sent shows **Not sent**. **Archived** threads have no reply box.
- **Notices** displays, the newest first and 25 to a page, each notice visible to your role as plain text with its title, publish date, and **Needs acknowledgement** badge where required. Staff with permission to publish notices also see each notice's status badge (**Draft**, **Scheduled**, **Published**, or **Withdrawn**).
- **Meetings** lists meeting bookings read-only, those to come first and then the past ones, with the learner's name (or learner number when directory details are unavailable), date, time range, meeting mode (**In person**, **Video call**, or **Phone call**), location where set, and status (**Booked**, **Cancelled**, **Attended**, or **No-show**). Private booking notes are never shown here.

## Family portal

Open **Family** from the menu to see one home page for your children. Only parent or guardian accounts can open this screen; staff, administrators, and learners see **No access**.

- **Needs your attention** shows what waits for the chosen child: fees to pay, trips waiting for your answer and leave waiting for a decision. **At a glance** shows attendance in the last 30 days and fees still to pay. When you have more than one child, choose another **Child** to see their numbers. Learners see the same for themselves in **My portal**, with **Work to hand in**.
- **Learner leave:** choose **Ask for leave**, give the first and last day and a short reason, and send it. **Show leave requests** lists your requests with the answer of the school. You can **Withdraw** a request while it waits. You get a message when the school has answered. Adult learners find the same on their own home; learners under age ask their family.

- **Child switcher:** if you have one child linked to your account, their name appears at the top. If you have two or more children, choose a **Child** from the dropdown (your selection is kept in the page address). Links below the child area open **Attendance**, **Fees**, **Report cards**, and **Issued documents** when those modules are available in your menu.
- **Summary cards:** each card shows a heading (such as **Absences this week**, **Unpaid invoices**, **Unread messages**, and **Notices**), a count in your institution's number format when present, and any severity label (**Info**, **Warning**, or **Critical**). Select a card to open its module page. When you have two or more children, **Totals for all your children** notes that card counts combine all of them.
- Previously loaded home data remains readable offline with **Last synced** under the heading. Opening **Family** offline without cached data shows **Family home could not be loaded.** When Nexus Assist is switched on for your institution and you are online, **Ask Assist** opens **Nexus Assist** from the page header.

## Learner portal

Open **My portal** from the menu to see your own home page. Only learner accounts can open this screen; guardians, staff, and administrators see **No access**.

- **Summary cards:** each card shows a heading (such as **Absences this week**, **Unpaid invoices**, **Unread messages**, and **Notices**), a count in your institution's number format when present, and any severity label (**Info**, **Warning**, or **Critical**). Select a card to open its module page.
- **Quick links:** opens **Timetable**, **Attendance**, **Report cards**, **Issued documents**, and **Messages & notices**, showing only the pages available in your menu.
- Previously loaded home data remains readable offline with **Last synced** under the heading. Opening **My portal** offline without cached data shows **Your portal could not be loaded.** When Nexus Assist is switched on for your institution and you are online, **Ask Assist** opens **Nexus Assist** from the page header.

## Staff portal

Open **Staff portal** from the menu to see your teaching day. Guardians, learners and institution leaders see **No access**.

- **Attendance** shows how many attendance sessions you have today. **Pending leave requests** shows requests awaiting a decision for your classes. Select either card to open the corresponding attendance page.
- When available, **Unread messages** and **Notices** show counts and open the corresponding page.
- **Quick links** opens the teaching tools available in your menu, including **Attendance**, **Timetable**, **Gradebook** and **Messages & notices**.
- Choose **Daily briefing** to open **Nexus Assist**. You can ask “What should I review today?” This button appears while you are online if your institution enables Assist and your role has access.
- Offline, you can read the last summary saved on this device. **Last synced** shows when it was fetched. If you open the portal offline before a summary has been saved, you see **Staff portal could not be loaded.**

## Dashboards

Open **Dashboards** from the menu or select **Key metrics** on the leader home page. Owners and administrators with dashboard access can see totals for their institution. Other roles see **No access** if they open the page directly.

- **Attendance, last 10 class days** shows the share of learners who attended, from registers that were handed in. **Fees collected** and **Fees outstanding** use the institution’s currency. **Open admissions** and **Active learners** show counts.
- **As of** gives the date and time of each metric in the institution’s time zone. When a trend is available, the tile shows **Increasing**, **Decreasing** or **No change** beside an icon.
- Offline, you can read the figures last saved on this device. **Last synced** shows when they were fetched. If you open the page offline before any figures have been saved, you see **Dashboards could not be loaded.** Reconnect and select **Try again**.
- Choose **Ask Assist** to ask about the metrics when you are online, your institution enables Assist and your role has access.

## Year-end rollover

Open **Year-end rollover** from the menu. Owners and administrators with rollover access can review runs and promotion decisions. Other users see **No access** when they open the page directly.

- **Start dry run** plans the next class of every learner. The current and the next academic year are proposed; the next year needs its classes first. Nothing moves until you confirm. The second class of a level goes to the second class of the next level.
- The newest run opens first. Select an entry under **Rollover runs** to see its status and the number of learners for each action.
- **Ready for the next year?** lists what is still open before you confirm: learners without a next class, classes that are too full, missing class teachers, subjects, timetables and fee plans, unpaid fees, refunds, exams, report cards, bus stops and hostel beds of learners who leave, and courses to archive. Select a point to open its page. The list informs; it does not stop you. Modules you do not use, or may not see, say so.
- **Promotion list** and **Detention list** print one page per class, or download as Excel, for the class you picked or for all. A list made from a dry run is marked **Draft**. You need the right to read learners.
- Unpaid fees always stay on the learner’s account in the next year.
- **Classes in this run** shows what happens to each current class, and for each class of the next year how many learners come, how many are already there and how many places are left. **Too many** marks a class that is over its limit.
- **Show learners of** picks one class. Tick learners, or **Select all shown**, then use **Change selected** to give them the same decision; **Change** edits one learner. **Changed by staff** marks a decision a staff member changed.
- When learners join, leave or change class after the dry run, the page says so and **Confirm rollover** waits until you use **Update dry run**. Decisions made by staff stay for learners who are still in the same class. **Discard dry run** throws the plan away.
- **Confirm rollover** closes the current classes and opens the new ones. If the academic year has not ended, the page warns you: learners leave their class at once.
- **Roll back** restores every class and status for 14 days; the page shows the days left. It is refused when one of the learners was changed after the rollover: correct those learners one by one.
- Changes need rollover management rights at the institution and an internet connection. Offline, runs and decisions you opened before remain available.
- **Ask Assist** is available online when your institution enables Assist and your role has access.

## Curriculum

Open **Curriculum** from the menu to inspect outcome frameworks, track syllabus coverage, and draft lesson plans. People without curriculum access do not see **Curriculum** in the menu and see **No access** if they open the page directly. **Last synced** under the heading shows when the data was last refreshed.

- **Outcomes:** choose an **Outcome framework** to view its outcomes as a nested tree with codes and statements, along with any **CASE import** or version badges. Where course outcomes are mapped to program outcomes, each outcome lists its mapped pairs and strength (**Low (1)**, **Medium (2)**, or **High (3)**).
- **Syllabus & coverage:** choose a **Subject offering** to view the **Syllabus coverage** meter (shown to one decimal place with covered and total topic counts) and each unit's topics in order. Every topic shows both an icon and a text status (**Not started**, **In progress**, or **Covered** with the covered date).
- **Lesson plans:** visible only to roles allowed to write or review lesson plans (learners and guardians with curriculum access see **Outcomes** and **Syllabus & coverage** only). Filter by **Subject offering** (**All subject offerings** by default) to see each plan's title, date, status badge (**Draft**, **Submitted**, **Approved**, **Returned**, or **Delivered**), and **Reviewer note** when a plan has been returned.
- **Drafting and editing lesson plans:** teachers choose **New lesson plan** to draft a plan or **Edit** on their own **Draft** or **Returned** plans. Choose a **Subject offering**, optional **Lesson date**, **Title**, at least one **Syllabus topics** checkbox, optional **Outcomes**, **Objectives**, ordered **Activities** (with **Add activity**, move up, move down, and remove buttons), and **Resources**, then choose **Save draft** or **Save changes**.
- Choose **Submit** on your own **Draft** plan when it is ready for review. A reviewer can open another author's **Submitted** plan with **Approve** or **Return**. In **Review lesson plan**, select the **Decision** and confirm it. A **Reviewer note** is required when returning a plan. The author can read the note, **Edit** the plan, save changes and **Submit** it again.
- After teaching an **Approved** plan, its author chooses the **Date taught** (today or earlier, by your institution's calendar day) and selects **Mark delivered**. Under **Syllabus & coverage**, the topics for that subject offering now show **Covered** with the date taught. Each newly covered topic increases the coverage meter.
- **Working offline:** previously loaded frameworks, syllabus units, and lesson plans remain readable offline. Saving, submitting, reviewing or marking a plan delivered while offline queues the change on your device (**Lesson plan saved offline. Waiting to sync.**) and syncs it automatically when you reconnect.
- **Ask Assist** is available online when your institution enables AI and your role allows it.

## Courses

Open **Courses** from the menu to browse the course spaces you teach or are enrolled in, follow course outlines and progress, and take part in class discussions. Roles without course access (such as parents and guardians) do not see **Courses** in the menu and see **No access** if they open the address directly. **Last synced** under the heading shows when the course list was last refreshed.

- **Course spaces:** courses stand by title. With more than 12, type in **Search** to find one; 25 are shown at a time. Each card shows the space title, kind (**Class**, **Course**, or **Community**), status (**Draft**, **Published**, or **Archived**), **Self-enrol** when learners can join themselves, and any summary or dates. Choose **Open** on a space to view its details, and **Back to courses** to return to the list.
- **Outline:** lists each module in order with any unlock date and prerequisite module names (**Prerequisites:**). Each item shows its kind (**Page**, **File**, **Link**, **Lesson**, **Assignment**, **Test**, **Live class**, or **Discussion**), completion rule (**No completion required**, **View to complete**, **Submit to complete**, or a passing score), and due date when set. Course managers also see **Unpublished** items.
- **Progress:** learners see **Your progress** as a completion bar with their percentage (to one decimal place) and completed item count, plus a **Done** badge on completed items. Staff see **Learner progress** as an overall count of learners with recorded progress and per-item completion counts, without a list of individual learners.
- **Discussions:** lists threads with **Pinned** threads first, reply counts, and a **Locked** badge when replies are closed. Select a thread to read replies arranged as a nested reply tree (**You** marks your own posts, **Participant** marks other authors, and **Edited** marks edited posts). Moderators also see hidden posts marked **Hidden**; other viewers do not see hidden posts.
- **Posting replies:** on an open thread, enter text under **Reply to thread** (up to 5,000 characters) and choose **Post reply**, or select **Reply** under any post to write a nested **Reply to post**. Locked threads hide the reply forms and show **This thread is locked. New replies are closed.**
- **Working offline:** previously opened course spaces, outlines, progress, and discussions remain readable offline. Posting a reply while offline saves it on your device (**Reply queued offline. It will sync when you reconnect.**) and sends it automatically when your connection returns.

## Content

Open **Content** from the menu to browse learning materials, inspect lesson blocks and attached files, check accessibility, and publish ready items. Roles without content access (such as parents and guardians) do not see **Content** in the menu and see **No access** if they open the address directly. Learners see **Published** items only and do not see check or publish controls. **Last synced** under the heading shows when the library was last refreshed.

- **Content library:** each card shows the item title, kind (**Lesson**, **Video**, **Audio**, **Document**, **SCORM 1.2**, **SCORM 2004**, **xAPI**, or **cmi5**), status (**Draft**, **In review**, **Published**, or **Archived**), version number, and an **AI-assisted** badge when drafted with AI help. Use **Filter by status** (**All statuses** by default) to narrow the list. Choose **Open** to view an item, and **Back to content** to return to the library.
- If you manage content, use **Upload a teaching file** in the library. Select a **File kind**, choose a **Teaching file** up to 2 GB, and select **Upload file**. You can upload images, videos, audio, PDFs, SCORM ZIP packages, and WebVTT captions. **Teaching file uploaded.** confirms the upload. Uploads require a connection.
- If you manage content, choose **New lesson** in the library or open a draft lesson and choose **Edit**. Enter a **Lesson title**, select the **Language**, and choose any linked **Outcomes**.
- Choose a **Block type** and select **Add block**. Enter **Lesson text**, choose an image and describe it in **Alt text** (up to 500 characters), or choose a video and its **Captions**. A video without captions can be saved as a draft and needs captions before publishing. For a question, enter its **Question ID**. For an embed, enter an HTTPS address in **Embed URL**. Its preview shows the host name.
- Use **Move up** and **Move down** to reorder blocks with the keyboard. **Remove block** asks for confirmation. **Save** creates or updates the draft. Editing clears its accessibility report to **Not checked** and keeps any **AI-assisted** label. When offline, **Save** queues the draft on this device until you reconnect.
- **Item details and assets:** shows the item's **Language**, linked **Outcomes** count, **Duration** when set, **Last updated** time, and **Learning package** details (manifest ID and launch path) for package items. **Assets** lists attached files with their file name, kind (**Image**, **Video**, **Audio**, **Document**, **Package**, or **Captions**), and file size. While connected, select **Open file** to open an attachment using a link that expires within five minutes. If the attachment is unavailable, you see **File not available.**
- **Lesson blocks:** for **Lesson** items, lists each numbered block in order: **Text** blocks as plain text, **Image** blocks with their file name and **Alt text**, **Video** blocks with their file name and caption track count, **Question** blocks with their question ID, and **Embed** blocks with the external host name only.
- **Accessibility check:** shows **Not checked** until a check is run, or **Checked …** with either **No accessibility issues found** or issues grouped with **Error** items first and **Warning** items next, each showing its problem (**Missing alt text**, **Missing video captions**, **Missing audio transcript**, **Low colour contrast**, or **Skipped heading level**) and location (**Block …** or **Whole item**).
- **Review & publish:** staff who manage content can select **Run accessibility check** to re-check captions, transcripts, alt text, and heading levels. Staff allowed to publish can select **Publish** on a **Draft** or **In review** item once no blocking errors remain (warnings do not block publishing; when errors remain, **Fix the errors to publish** is shown and **Publish** is disabled). Items marked **AI-assisted** still require a person to review and publish them.
- **Working offline:** previously loaded content items, assets, blocks, and accessibility reports remain readable offline. Choosing **Run accessibility check** or **Publish** while offline queues the action on your device (**Accessibility check queued offline. It will sync when you reconnect.** or **Publish queued offline. It will sync when you reconnect.**) and syncs automatically when you reconnect.

## Assignments

Open **Assignments** to see homework: what is due next stands first, then the past ones. Use **Filter by status** and **Course** to narrow the list. A teacher who sees the homework of other teachers too starts with **My courses**; choose **All courses** for the rest. Each assignment shows its course, its due time and any **Group work** or **Peer review** label. **Last synced** shows when the list was refreshed.

Choose an assignment title to read its instructions, opening time, due time, any late deadline, allowed answer formats and maximum marks. **Feedback only** means the assignment carries no marks.

- As a learner, enter **Answer text** or an **Answer link (HTTPS)** when the assignment allows it. Choose **Save draft** to keep editing or **Submit** to send your answer. **Upload comes later** means file, photo and audio uploads are unavailable.
- After the due time, **Late** appears before you submit. When the late deadline passes or the assignment closes, your work becomes read-only. **Returned** and **Resubmission requested** identify work you can revise while submissions are open.
- When offline, open a previously viewed assignment and save or submit your work. **Queued — will send when online** confirms that the device has stored the change. Reopen the assignment screen when connected to sync, then check the submission status. The deadline applies when the submission reaches the service.
- If you teach or manage the course, **Submissions** shows who submitted work, each attempt’s status and number, and when it was sent. Answer content and marking controls are hidden. Guardians do not have an **Assignments** menu entry.

## Online tests

Open **Online tests** from the menu to browse tests grouped by course space. Use **Filter by status** (**All statuses** by default) to narrow the list. Each card shows the test title, mode (**Practice**, **Graded**, or **Adaptive**), status (**Draft**, **Scheduled**, **Open**, **Closed**, or **Archived**), opening and closing times, and a **Proctored** label when proctoring applies. Only staff who manage tests see **Draft** tests. **Last synced** shows when the list was refreshed.

Choose a test title to view its rules and sections, and select **Back to online tests** to return to the list. Opening a test that does not exist or belongs to another institution shows **Test not found**.

- **Rules and sections:** shows opening and closing times, **Time limit** (or **No time limit**), **Attempts allowed** (or **Unlimited**), **Pass mark** as a percentage (or **None**), **When results show** (**Immediately**, **After close**, or **When released by staff**), a note when the test is **Proctored**, and the ordered **Sections** (each showing either its fixed item count or how many items are drawn from a question pool).
- **Attempts:** lists attempts with attempt number, status (**In progress**, **Submitted**, **Auto-submitted**, **Marked**, or **Released**), started and submitted times (or **Not submitted yet**), and score when released (otherwise **Not released**). Learners see only their own attempts and never see unreleased scores. Teaching staff see class attempts with learner names. Written or chosen answers are never shown on this screen.
- **Item statistics:** shown only to staff with permission to manage tests. The table lists **Item**, **Responses**, **Facility** (percentage answered correctly), and **Discrimination** (to two decimal places, or **—** when unavailable).
- **Access and offline reading:** roles without online-test access (such as parents and guardians) do not see **Online tests** in the menu and see **No access** if they open the address directly. Previously loaded lists and opened tests remain readable offline with **Last synced**.

### Taking a test

Open a test and choose **Start test** while connected. You can start during the test’s open period if you have an attempt left. Choose **Resume** to return to an attempt in progress.

Each question shows the available marks and any penalty for a wrong answer. Select an option, tick all that apply, or type your answer. For a number, use your usual decimal separator. For an ordering question, use **Move up** and **Move down**, or choose **Use this order** to accept the displayed order.

Use **Previous**, **Next**, or a numbered question button to move around. Each button shows whether you answered the question. Choose **Flag for review** to mark a question to revisit. Check for **Saved** or, while offline, **Saved on this device — will sync**. If you see **Not saved, retry**, choose **Try again** on that question.

Choose **Submit test** to see how many questions are unanswered or flagged. **Cancel** returns to your answers. **Confirm submission** finishes the attempt. When time runs out, answers lock and submission starts automatically. Offline submissions wait on this device and sync after the answers when the connection returns. After **Submitted**, you see your score if it has been released, or **Results not released yet**.

## Proctoring review

Open **Proctoring review** to see sessions grouped by test. Each learner’s row shows the session status, start and end times, identity result and number of pending flags. Choose the learner’s name to open that session. Use **Back to proctoring review** to return to the list.

Under **Flags**, read what happened, who or what reported it, and when it occurred. An **AI suggestion** includes the reason and confidence percentage. Choose **Dismiss** to close a signal, or enter a **Review note** of up to 1,000 characters and choose **Uphold**. Neither decision changes the learner’s attempt or score. A reviewed flag shows the outcome, reviewer, time and any note. If someone else reviewed it first, **Already reviewed** appears with the saved decision.

Under **Identity check**, staff with permission to manage proctoring can choose **Verified** or **Not verified** for a pending check. Choose **Confirm decision** to save it or **Cancel** to go back. A person makes this decision. When the test has no identity check, the result reads **Not required**.

Previously loaded sessions are readable offline. When **Connect to review** appears, reconnect to record a decision. Learners and guardians have no access to this screen.

## AI tutor and learning paths

Open **AI tutor and learning paths** and choose a **Course space**. **Last synced** shows when the space list was last refreshed. Previously loaded learning records can be read offline.

- In **Mastery**, staff choose a learner to see their level, score, evidence count and last update for each outcome. Learners with access see their own progress.
- In **Learning paths**, follow the steps in order. Each step gives its status and explains why it was suggested. An **AI** label marks an adaptive path. A **Locked** step is unavailable.
- Managers can open **Tutor settings** to enable the tutor, choose its teaching mode and audience, select published sources and set the daily message limit. **Allow staff to read new session transcripts** applies to future sessions. Choose **Save** while connected. If **AI is switched off for your institution** appears, the tutor cannot be enabled.
- Staff with transcript access can open **Tutor sessions** to see the learner, session times and message count. Choose **Open transcript** to read the conversation. Tutor answers carry the **AI** label and list their **Cited sources**. A session that allowed staff access when it started can be read later. An authorized reviewer can also read a session **Flagged for review**. Other private sessions show **This transcript is private**.

## Live classes

Open **Live classes** and leave **Course space** set to **All**, or choose a space. Select a session title to see its scheduled times in your institution’s time zone. **Recorded** means recording is enabled for the session.

Hosts can select **Schedule a session**, choose a course space, enter a **Session title**, **Start time** and **End time**, then choose **Schedule**. Enter the times in the device time zone shown on the form. You are the host. **Record this session** enables recording. **Suggest attendance from participation** lets join times inform attendance suggestions. A teacher still submits the roll.

Under **Participation**, teaching staff see how many people joined and the total minutes they spent in the session. Learners see their own join times and minutes. **Recordings** shows the recording status, available duration and size, deletion date and participant notice. Learners see ready recordings shared with them.

A **Session summary** marked **AI generated** comes from the session recording. The time beside each chapter marks its start in minutes and seconds. Hosts can review a **Draft** and choose **Publish** to share it with learners. Learners see **No summary yet** until publication. Your institution must enable AI summaries for a host to publish.

Offline, you can read sessions already saved on this device. **Last synced** shows when the list was last refreshed. Scheduling and publishing need a connection.

## Early years diary

Open **Early years diary**, choose a **Child** and a **Day**. The day opens on today. Entries are listed newest first with their time, type and details, such as **Amount: Most**, the time a nap ended, or the nappy state. **Shared with family** or **Staff only** shows who can read each entry. **Last synced** shows when the diary was last refreshed. Days already loaded on this device can be read offline.

Carers can choose **Record an entry**, pick an **Entry type** (**Meal**, **Drink**, **Nap**, **Nappy**, **Toilet**, **Activity** or **Note**), set the **Time** and fill in only what that type needs: an **Amount** for meals and drinks, **Nap ended at** for naps, or the nappy state. Add an optional **Note** of up to 500 characters and tick **Share with family** to let the family read it. Choose **Save entry**. Times use this device's time zone and must be within the last 7 days.

Without a connection the entry is **Saved on this device. It will send when you are back online.** It shows **Waiting to send** until it has been sent, once, when you reconnect.

Parents and guardians see only shared entries of their own children and cannot record entries. Learners have no access. The diary has no medication or health fields: those belong in health records.

## Inclusion support

Open **Inclusion support** to see the support plans you may see: plans where you are the coordinator or on the team, or every plan in the institution if you manage support plans. Each plan shows the learner, the plan type, its status, and when it started and is due for review. **Last synced** shows when the list was last refreshed. Plans already loaded on this device can be read offline.

Choose **Open plan** to see the plan's **Strengths** and **Needs**, and the **Goals**, **Accommodations**, **Sessions** and **Progress** tabs. **Back to plans** returns to the list. A goal marked **AI draft** was first suggested by AI. While it is still a draft it shows **Needs a person's approval** and does not count until a person approves it. Accommodations show where they apply, any extra time, and whether they are **In use**.

On an **Active** plan, staff can record work while connected:
- In **Sessions**, choose a goal or **No specific goal**, the **Session date** and **Minutes** (1 to 600), add an optional **Note** of up to 2,000 characters and choose **Save session**.
- In **Progress**, choose an active goal, the **Recorded on** date and a **Rating**, then choose **Save progress**.

Dates must be between the plan's start and today. Plans that are drafts, under review or closed show no recording forms. If a plan stops being active while you record, you see **This plan is not active.** Offline, the save buttons are turned off and **Recording needs a connection.** appears.

Plan details are private: learners and families have no access to this screen, and creating or changing plans, goals and accommodations is not available here yet.

## Portfolios and media

Open **Portfolios and media** (in institutions whose plan includes it, such as preschools and skills academies). **Last synced** shows when the portfolio list was last refreshed. Portfolios already loaded on this device can be read offline.

- **Portfolios:** choose a **Portfolio** to see its **Entries**, newest first: photos or videos, observations, assignments, credentials and reflections, who added each one and how many learning outcomes it is tagged with. Use **Open file** on a media entry while connected. Staff see every portfolio; learners and families see only their own portfolios that are shared with them. Families never see a photo or video unless every family of every child in it has allowed sharing.
- **Exports:** anyone who can read a portfolio can choose an **Export format** (**ZIP archive** by default, or **PDF file**) and select **Request export** while connected (**Requesting an export needs a connection.** appears when offline). Each row lists the format, status (**Being prepared**, **Ready**, **Failed**, or **Expired**), and its requested, ready, and expiry times in your institution's time zone. A **ZIP archive** includes only the entries you can see and excludes media tagging other learners; if a portfolio exceeds the ZIP limit, you see **This portfolio has too many files for one ZIP.** A **PDF file** stays **Being prepared** with **PDF exports are not available yet.** On a **Ready** export that has not expired, select **Download** to open it through a link valid for up to five minutes (if the file is missing, you see **File not available.**). **Expired** exports cannot be downloaded.
- **Media library** (staff): each item shows its file name, when it was taken, who may see it (**Staff only**, **Families of tagged learners** or **Families in the class**), whether it is **Cleared to share**, **Waiting for families** or **Blocked by a family**, and how many learners are tagged. A caption written by AI carries the **AI caption** label. Choose **Open file** while connected to open the stored file through a short-lived link. If the file is missing or you can no longer open it, you see **File not available.**
- Staff who manage media can use **Upload media** while connected. Choose a photo, video, audio file or PDF up to 200 MB. **Taken at** starts at the current local time and can be changed. Choose **Who can see this**, add an optional **Caption** of up to 500 characters and select up to 30 **Tagged learners**. Family sharing requires at least one tagged learner and permission to share. Choose **Upload** and wait for **Media uploaded.** The browser removes private photo metadata such as location before uploading.
- **Media sharing** (parents and guardians): choose your **Child** to see the **Current answer**, pick **Allow sharing** or **Do not share**, and choose **Save answer**. **Do not share** hides photos and videos of your child from other families at once; you can change your answer at any time. Saving needs a connection. If you are not allowed to decide for this child, you see **You cannot answer for this child.**

Adding portfolio entries is not available here yet.

## Early warning

Open **Early warning** to see learners who may need support. Teachers see learners in the course spaces they teach; staff who manage interventions see every learner. Families and learners have no access to this screen. It needs a connection.

Each score in the list carries the **AI estimate** label, its level and percentage, its strongest reason and whether a person has reviewed it. Filter by **Risk level** and choose **Open** to see **Why this estimate**: every reason, strongest first, with its weight, a short explanation and the module it came from.

An AI estimate is only a suggestion. While a score is **Waiting for a person's review**, staff choose **Confirm** or **Dismiss** and **Save review**. Dismissing needs a **Note**. If someone else reviewed it first, you see **This score was already reviewed.**

Under **Interventions**, everyone with access sees the learner's interventions with their type, status, dates, plan and outcome. Staff who manage interventions can **Plan an intervention** (type, title, plan, start and review dates, optionally linked to the score) and move an open intervention to another status with **Update**. A **Completed** intervention needs its **Outcome**. **Back to the list** returns to the scores.

## Library

Open **Library** to search the catalogue and follow borrowing. Everyone in the institution with library access can use it, including learners and families. Paying or waiving fines still happens at the library desk. Pages you have opened stay readable offline and show when they were **Last synced**.

Under **Catalogue**, type in **Search title, author or subject** or pick a **Kind**. Each title shows its kind, a **Digital** badge when it is read online, and a note when it was catalogued from an ISBN lookup or with AI from a photo — library staff check those records before they are used. **Open** shows the details and every copy with its status (**Available**, **On loan**, **On hold**, **In repair**, **Lost**, **Withdrawn**) and how many copies are available now. When no copy is on the shelf and the title is not read online, **Place hold** puts you in the queue and shows your number. **Back to the catalogue** returns to the list.

**My library** shows your own loans (with borrowed, due and returned dates), **Holds** (your place in the queue or **Collect by** a time), **Fines** and **Reading suggestions**. Each suggestion carries the **AI suggestion** label and says why it was made from your own borrowing. **Renew** moves the due date of your own loan on (up to three times, and not while someone is waiting for the book); **Cancel hold** leaves the queue after you confirm. Reading history is private: families see only their child's current loans and fines — never past loans, holds or suggestions — and cannot renew or reserve for them.

Library staff who manage circulation also see **Circulation**. **Issue a copy** lends a **Copy** on the shelf to a **Borrower** with a **Due date** (two weeks ahead unless you change it, at most 120 days); it works offline too — the loan is **Saved on this device** and sent once you are back online. Below it is every **Current loan** (overdue first, with the borrower and due date) with **Return** (after you confirm; the next person waiting is told the book is ready) and **Renew**, and every **Open fine** with the total. Past loans are not listed there. Returning, renewing and holds need a connection: offline these buttons say **Connect to save this change.** If a copy or loan changed meanwhile you see a short message asking you to refresh.

The desk shows only what is out or still to pay, 25 at a time: overdue loans first, then those due next. The catalogue shows 25 titles at a time.

## Test prep

Coaching and test-prep institutes open **Test prep** to follow mock test series. Only staff have access in this version; learners and families do not see it. Series, ranks and reports are read-only for now. Pages you have opened stay readable offline and show when they were **Last synced**.

Under **Test series**, each series shows its code, the exam it prepares for, its status (**Draft**, **Running**, **Completed**) and how many tests it has. **Open** shows the ranks for a chosen **Test**: each learner's rank of all participants, score of the maximum (scores can be below zero when wrong answers cost marks), percentile, and section scores. **Back to the series** returns to the list.

**Doubts** lists learners' questions with their status; filter by **Status** and choose **Show answers**. An **AI answer** is always labelled and lists its **Sources**; **Checked by a teacher** shows when a teacher confirmed it. A **Teacher answer** was written by staff. Teachers who answer doubts can write in **Your answer** and choose **Send answer** (the doubt becomes answered), use **Mark as checked** on an AI answer they have confirmed, and **Close doubt** after confirming — a closed doubt takes no more answers. These need a connection: offline they say **Connect to save this change.**

**Learners** shows one learner at a time: **Weak-topic plans** carry the **AI plan** label and say whether a teacher has shared them (**Draft — not shared with the learner** or the date shared), with each topic, the reason and how many practice items are suggested. A teacher reviews a draft plan and chooses **Share plan**; the confirm step reminds you the plan was made by AI, and the learner sees it only after you share it. **Parent reports** show the period, tests taken, average percentile, attendance, the teacher's comment and whether the report was sent.

## Courses & sessions

Skill and online institutes open **Courses & sessions** to follow rolling courses sold in session packs. Only staff have access in this version; learners and families do not see it. Staff who manage bookings record packs, book learners and cancel bookings; courses, packs and sessions themselves are read-only for now. Pages you have opened stay readable offline and show when they were **Last synced**.

Under **Courses**, each course shows its code, how it is taught (**In person**, **Online**, **Hybrid**), how long one session lasts, the ages it is for (**All ages** when open to everyone) and its status (**Draft**, **Active**, **Retired**). Below it are its **Session packs**: number of sessions, how many days the pack is valid and the price. **Trial** marks a trial pack; **Not on sale** marks a pack that is no longer sold.

**Sessions** shows **Upcoming** sessions (from today, in your institution's time zone) or **Past** ones: course, start and end time, teacher, number of places, the kind (**Regular**, **Trial**, **Make-up**) and status. **Open** lists the session's bookings: each learner's status, whether the booking **Uses a session from the pack** or **No session used**, and **Make-up for an earlier booking** where it replaces a missed class. For a scheduled session that has not started, **Book a learner** offers the learners whose pack fits the session; pick one and, if it makes up a missed or institution-cancelled class, choose it under **Make-up for** (a make-up uses no pack session). Booking works offline too: it is **Saved on this device** and sent once you are back online. **Cancel booking** asks **Who cancels?** — the institution always gives the pack session back; a learner who cancels less than a day before the start keeps it used. Cancelling needs a connection. **Back to sessions** returns to the list.

**Record a pack** (above **Learners**) records a pack a learner bought: choose the **Learner** and **Pack**, and for a paid pack the **Fee invoice** that pays for it — payments themselves are taken in **Fees**, never here. A learner can have one trial per course. Recording needs a connection. **Learners** shows one learner at a time: their **Session packs** (sessions used, expiry date and status), **Level exams** (course and level, date, board, result and **Credential issued** when there is one) and **Practice feedback**. Practice feedback is written by AI, always carries the **AI feedback** label and says whether a teacher has shared it (**Draft — not shared with the learner** or the date shared).

## Academics

Universities and vocational institutions open **Academics** to follow programme credit rules and learners' progress towards a degree. Only staff have access in this version; learners and families do not see it. Registrars decide elective requests and review AI path advice; rules, windows, audits and theses are read-only for now. Pages you have opened stay readable offline and show when they were **Last synced**.

**Requirements** lists each credit rule of a programme: its category (for example **Core**, **Elective**, **Project**), the credits it needs (a range, or **At least** a minimum) in its credit system, and the subjects that count towards it.

**Registration** lists elective registration windows with their opening and closing times, the credit range a learner may take and the status (**Draft**, **Open**, **Closed**). **View requests** shows each learner's request with its status (**Submitted**, **Confirmed**, **Waitlisted**, **Not accepted**, **Withdrawn**), the subjects chosen in order of preference and who decided it and when. Registrars see **Confirm**, **Waitlist** and **Reject** on a submitted or waitlisted request in an open or closed window (not a draft one); **Reject** asks first, and a waitlisted request cannot be waitlisted again. Decisions need a connection: offline the buttons say **Connect to save this change.** If the request changed meanwhile you see a short message asking you to refresh. **Back to windows** returns to the list.

**Learners** shows one learner at a time: the **Degree audit** (credits earned of those required, GPA, each rule **Met** or **Not met**, and whether the learner is eligible to graduate — a person still confirms graduation), **Theses** (title, stage, supervisors, external examiner and milestones) and **Path advice**. Path advice is written by AI, carries the **AI advice** label, lists the suggested subjects with reasons and any warnings, and says whether an advisor has reviewed it. It never registers a learner. Draft advice is shown only to staff who decide registrations; they check it and choose **Mark as reviewed** — the confirm step reminds you the advice was made by AI, and the date you reviewed it is then shown.

## Online store

Test-prep, skill and online institutes open **Online store** to see what they sell online. Only staff have access in this version; learners and families do not see it. Store managers publish and archive products, switch coupons and refund orders; creating and editing products and coupons comes later. Pages you have opened stay readable offline and show when they were **Last synced**. Payments happen on the payment provider's page, so card details are never shown or stored.

**Products** lists each product with its kind (**Course**, **Session pack**, **Bundle**, **Subscription**), status (**Draft**, **Published**, **Archived**), price (and the earlier price when it was reduced), billing period and free trial for subscriptions, how many items it includes and who published it. **AI-drafted copy** marks a product whose text was drafted by AI; a person publishes it. Store managers see **Publish** on a draft — for AI-drafted copy the confirm step reminds you it is published as written — and **Archive** on a published product, which takes it off sale while earlier buyers keep their access. A bundle can be published only when all its items are, and a product inside a published bundle cannot be archived.

**Coupons** shows each code with its discount, the products it applies to (**All products** when not limited), its validity dates, how often it was used and whether it is **Active**. Store managers can **Switch off** a coupon and **Switch on** one that has not expired and still has uses left.

Staff who can see orders also get **Orders** and **Subscriptions**. Orders are listed newest first with the total, status and buyer; **Show details** lists the lines, subtotal, discount, tax, total, coupon, payment provider reference and payment time. Buyer e-mail addresses are shortened (for example **a•••@example.com**) unless you manage the store. Store managers can **Refund** a **Paid** or **Fulfilled** order in full after confirming the amount; in this version only the demo payment provider can refund, and other providers show **Refunds for this payment provider are not available yet.** Store changes need a connection: offline the buttons say **Connect to save this change.** **Subscriptions** shows each subscription's product, status and current period, and **Ends at the end of this period** when it will not renew.

Store managers also see **Affiliates**: each partner's code, commission rate, status, shortened payout e-mail and the commission on each sale made through them.

## Surveys

Learners, families and staff open **Surveys** to see the surveys addressed to them and answer open ones; creating, editing, opening or closing surveys comes later. Pages you have opened stay readable offline and show when they were **Last synced**, and answers recorded offline send once when you reconnect.

The list shows each survey you may see with its status (**Draft**, **Open**, **Closed**, **Archived**), an **Answered** badge once you have answered it, kind, audience, privacy level and dates. **Anonymous — no names are stored** means no one's identity is kept (only a separate answered mark stops repeats); **Confidential — only the survey owner sees answers** means names are kept but only the owner sees them; **Named** means answers carry your name. A teacher feedback survey also says who it is **About**. Viewers who do not manage surveys see only open or closed surveys addressed to their role. Surveys that are open inside their window, not yet answered and addressed to your active role show **Answer**; other surveys show **Open**.

Opening an answerable survey shows **Your answers** with the privacy level first, followed by each question marked **Required** or **Optional**: rating scales, single-choice options, multiple-choice checkboxes and free-text boxes with a live character counter. Unanswered optional questions are left out, and missing required answers block sending with **Answer every required question before sending.** Choose **Send answers** to submit: online you see **Thank you, your answers were sent.** and the form closes; offline you see **Saved on this device. It will be sent when you are back online.** and the answers upload once when your connection returns with the survey open. If a survey has closed or you have already answered it, you see **This survey is closed or you have already answered it.** **Back to surveys** returns to the list.

Staff who may read results also see **Results** question by question (learners and families never see results or themes): the number of responses, the average for ratings and how many chose each rating or option. When fewer people answered than the survey's minimum, the result says **Hidden — fewer than … responses** so no one can be identified. Free-text answers are never listed. Results of a teacher feedback survey are shown only to the staff member it is about and their manager.

**AI theme summaries** (shown only to staff who may read results) describe what free-text answers have in common, without quoting anyone: each carries the **AI summary** label, says how many responses it is based on and whether a person has published it, and lists themes with how often they were mentioned and their tone.

## Credentials

Everyone who may see credentials opens **Credentials**. Pages you have opened stay readable offline and show when they were **Last synced**; issuing, revoking, changing family visibility (**Connect to save**) and checking a code need a connection.

Staff who issue credentials see **All issued credentials**; learners see **Your credentials** and parents see **Your children's credentials**. Each credential shows its name, status (**Valid**, **Revoked** or **Expired**), format (**Open Badges 3.0**, **W3C verifiable credential** or **PDF only**), issue and expiry dates and its **Verification code**. On revoked credentials, only issuers see the revocation date and reason.

Staff who hold issuing permission with an active staff profile can choose **Issue credential** to pick an active **Template**, a **Learner** and up to 10 entries under **Portfolio evidence (optional)**. Submitting shows **Credential issued.** with the new **Verification code** and an **Issue another** button. On any issued credential, issuers can choose **Revoke** to open **Revoke credential**, enter a required **Revocation reason** (up to 300 characters) and confirm with **Revoke credential**; public verification then shows it as **Revoked**.

Learners with an active learner profile see **Hide from family** on each of their own credentials to hide it from the family view (marking it **Hidden from family**), or **Show to family** to share it with their family again.

Staff who issue credentials also see **Templates**: each template's kind (**Certificate**, **Badge**, **Diploma**, **Micro-credential**), format, how long it stays valid (**Does not expire** or a number of months), status and the criteria a learner must meet. Editing templates comes later.

**Check a code** lets anyone check the code printed on a certificate or badge: type it and choose **Check**. The answer says whether it is **Valid**, **Revoked**, **Expired** or that **No credential matches this code**, with the credential, the institution and the dates — never who holds it. Checking a code needs a connection.

## HR & recruitment

Owners and administrators open **HR & recruitment** to review and manage staff records, onboarding checklists, approved positions and hiring. **Staff**, **Positions** and **Recruitment** include online actions for administrators with the matching access (creating onboarding tasks comes later). Lists you have already opened stay readable offline and show when they were **Last synced**; opening a section that was not loaded yet while offline shows **Connect to load more**, and actions are disabled offline with **Connect to make changes**.

**Staff** opens with those who start or leave soon, then everyone by name; people who left stand at the end. Type a part of a name or an employee number, or choose a **Status**, to find someone. **Positions** shows posts to fill first, **Recruitment** the job posts that are open now.

**Positions** shows positions at the places you can read. **Staff** and onboarding checklists follow the staff member’s current institution and campus, even when the position covers several campuses.

**Staff** lists each staff record with the person's name, employee number, position, employment type, status (**Onboarding**, **Active**, **On notice** or **Left**), start, end and probation dates, and line manager. Staff managers see **Change status** on **Onboarding**, **Active** and **On notice** records to open **Change employment status** and move to an allowed next status (**Onboarding** to **Active**, **Active** to **On notice** or **Left**, or **On notice** to **Left**). Choosing **Left** requires a **Reason for leaving** and an **End date** on or after the start date; no status control appears once a record is **Left**. Choose **Onboarding tasks** on a staff row to expand its checklist with each task's kind, status (**Done** or **Pending**), due date, owner and completion details, or **Hide onboarding** to close it. Staff managers see **Mark done** on each **Pending** task; completed tasks show who completed them and when. When no staff records exist, you see **No staff records yet**.

A person becomes staff by invitation in **Users & access**. A line above the list tells staff managers how many staff members have no staff record yet. **Add staff record** creates it: choose the **Staff member**, the **Status** (**Active** or **Onboarding**), an **Employee number** and the **Employment type**, and optionally a **Position**, a **Line manager**, **Probation ends** and a **Contract end date**. **Edit** changes these later, and **Campus** moves the person to another campus. A record that is **Left** can no longer be edited, and leaving ends the person's staff membership on the **End date**.

**Positions** lists approved institution posts with code, title, department, employment type, how many slots are filled (for example **2 of 3 filled**) and status (**Open**, **Frozen** or **Closed**). Staff managers see **Freeze** on an **Open** position, **Reopen** on a **Frozen** position, and **Close** on either to open **Close position** and confirm that closing is final. No controls appear on **Closed** positions. **Add position** creates a position with its **Title**, **Code**, **Department**, **Campus**, **Employment type** and **Headcount**; **Edit** changes it. The headcount cannot go below the number of people who hold the position.

Administrators with recruitment access also see **Recruitment**. **Job posts** shows each post's title, status (**Draft**, **Published** or **Closed**), **AI-drafted** badge when text was drafted by AI, external channels and closing date. Recruitment managers see **Publish** on a **Draft** post (for AI-drafted posts the confirmation step reminds you it is published as written) and **Close job post** on a **Published** post, each with a confirmation dialog. Choose **View applicants** on a job post to list its applicants with stage (**Applied**, **Screening**, **Interview**, **Offer**, **Hired**, **Rejected** or **Withdrawn**), source and application date. Contact details are never shown in lists.

Choose **View applicant** to open one applicant's details: full name, stage, rejection reason when rejected, e-mail, phone number, uploaded CV file name and size, and **Keep until** retention date. Recruitment managers see stage actions on active applicants (**Applied**, **Screening**, **Interview** or **Offer**): **Move to Screening**, **Move to Interview** or **Move to Offer** advances one step at a time, **Hire** appears on **Offer** only once an offer is **Accepted**, **Reject** opens a dialog with a required **Rejection reason**, and **Withdraw applicant** confirms marking the applicant as **Withdrawn**. No stage controls appear for **Hired**, **Rejected** or **Withdrawn** applicants. Below the header you see:

- **CV screening suggestions**: each AI suggestion sits in a panel labelled **AI suggestion — a person decides**, showing its match band (**Strong**, **Partial** or **Weak**), criteria and evidence under **Reasons**, **Bias check passed** or **Bias check not passed**, and the human decision (**Pending**, **Accepted** or **Overridden**) with who decided and when. On a **Pending** suggestion, reviewers with screening decision access see **Accept** and **Override**, each confirming **The applicant's stage does not change.** Decided suggestions show the recorded decision only.
- **Interviews**: mode (**In person**, **Video** or **Phone**), scheduled time and duration, status (**Scheduled**, **Done**, **Cancelled** or **No-show**) and panel recommendation (**Hire**, **Hold** or **Reject**). On a **Scheduled** interview, recruitment managers see **Record outcome** to choose **Done** (with a required **Recommendation**), **Cancelled** or **No-show**.
- **Offers**: status (**Draft**, **Sent**, **Accepted**, **Declined** or **Withdrawn**), position, annual salary and start, sent and response dates. Recruitment managers see **Send offer** on a **Draft** offer, and **Record accepted**, **Record declined** and **Withdraw offer** (with confirmation) on a **Sent** offer.

Choose **Back to applicants** to return to the job post and applicant list.

## Staff attendance & leave

Staff members open **Staff attendance & leave** from the menu to review their shift, daily attendance, clock events, leave balances and leave requests, clock in and out (including offline), and apply for, cancel or decide leave (manual clock corrections, shifts, policies and leave documents come later). Parents, guardians and learners do not see this module and receive **No access** if they open its address directly. Lists you have already opened stay readable offline and show when they were **Last synced**; opening a tab or detail that was not loaded yet while offline shows **Connect to load more**, and leave actions are disabled offline with **Connect to make changes**.

Days, clock events and leave requests start with the newest, 25 to a page. If you may approve leave, the **Leave** tab begins with **Leave waiting for a decision**: the requests of all staff, the next to begin first. Open one to read the reason and decide. This list needs a connection and is not kept on the device. **Staff member** lists the staff by name, if you may read staff records.

- **Staff member** picker: owners, administrators and leave approvers see a **Staff member** selector above the tabs. It defaults to **My records** and lets you switch to another staff member's records without changing the page address. Leave approvers who do not manage attendance policy see only the **Leave** tab for another staff member. Staff without administrative or approval access see only their own records and no picker.
- **Attendance** shows your clock control and three sections:
  - **Clock in** / **Clock out**: shown on **My records** only for roles allowed to clock in and out (hidden when another staff member is selected). The button switches between **Clock in** and **Clock out** based on your latest event. Online it confirms **Clocked in at …** or **Clocked out at …** (time only). Offline it stays enabled, saves locally with **Saved on this device — sends when online**, and sends once when your connection returns.
  - **Current shift**: shift name, start and end times, break length, and working days (or **No shift assigned**).
  - **Attendance days**: listed newest first with the date, status (**Present**, **Late**, **Half day**, **Absent**, **On leave**, **Holiday** or **Weekly off**), late minutes when late, **First in**, **Last out**, and **Worked** duration. When no attendance records exist, you see **No attendance yet**.
  - **Clock events**: each **Clock in** or **Clock out** with its time, capture method (**App**, **Kiosk QR**, **NFC** or **Manual**), and geofence result (**Inside geofence**, **Outside geofence** or **Not checked**). Manual entries show who recorded them; manual reasons are never shown in the list.
- **Leave** appears for roles allowed to request leave and shows:
  - **Leave balances**: each leave type for the current year with **Granted**, **Carried**, **Taken**, **Pending** and **Left** days.
  - **Leave requests**: leave type, date or date range, days requested, status (**Pending**, **Approved**, **Rejected** or **Cancelled**), and who decided it and when. On **My records**, choose **Apply for leave** (online only) to pick a **Leave type**, **From date**, **To date**, **Day span** (**Full day**, **First half** or **Second half**, shown for single-day requests), optional **Reason (optional)** (up to 500 characters) and **Cover needed**, then choose **Submit request**. Overlapping dates or insufficient balance show **Overlaps another request or exceeds your balance**. Choose **View details** (or **Hide details**) on a request to open **Request details**, which shows the day span and — only when returned for your role — the **Reason**, **Decision note** and **Supporting document** file name. On your own **Pending** requests, **Request details** includes **Cancel request** (with a **Cancel leave request** confirmation). On another staff member's **Pending** request, leave approvers see **Approve** and **Reject** (which opens **Reject leave request** with a required **Decision note**); approvers never see **Approve** or **Reject** on their own requests. When no requests exist, you see **No leave requests yet**.

## Payroll

Staff members open **Payroll** from the menu to view their own published payslips and open payslip PDFs; administrators and payroll roles also review pay runs, calculate, approve, publish payslips, mark paid or cancel pay runs, decide AI anomaly flags, and review statutory filings and bank payment file metadata (creating pay runs, salary structures, rule packs, filing actions and bank file actions come later). Parents, guardians and learners do not see this module and receive **No access** if they open its address directly. Payroll works online only and never keeps salary data on the device: when offline, the screen shows **Needs a connection** or **Connect to see payroll** and hides all payroll details; if the connection drops during an action, **Connect to make changes** appears.

Payslips of a pay run, filings and bank files come 25 to a page, the newest first.

- **My payslips** is available to every staff member with access and lists your published payslips newest pay date first with the pay period or publication date and **Net pay** (or **No payslips yet**). Choose **View details** (or **Hide details**) to open **Payslip details** with **Earnings** and **Deductions** lines, **Gross**, **Deductions**, **Net**, **Paid days**, **Loss-of-pay days**, and the masked **Bank account** showing only the last four digits (**•••• 1234**). Line items and bank digits never appear in the list view. When a payslip has an attached PDF, **Open payslip PDF** fetches a short-lived link and opens it in a new tab without storing the link.
- **Pay runs** appears only for payroll roles and lists pay runs newest first with period, **Pay date**, status (**Draft**, **Calculated**, **Approved**, **Paid** or **Cancelled**), staff count, **Gross**, **Deductions** and **Net** totals, and who approved the run and when (or **No pay runs yet**). Choose **View pay run** to open a run without changing the page address, and **Back to pay runs** to return:
  - **Pay run actions**: staff with permission to run payroll see state controls matching the run's status — **Calculate** and **Cancel** on **Draft** runs; **Recalculate**, **Approve** and **Cancel** on **Calculated** runs (**Approve** refuses with **Resolve critical AI flags before approving** while any **Critical** flag stays **Open**); **Publish payslips** and **Mark paid** on **Approved** runs; and **Publish payslips** on **Paid** runs while any payslip is still unpublished. **Cancel** and **Mark paid** ask for confirmation in a dialog, and no controls appear on **Cancelled** runs.
  - **Payslips** lists each staff member's payslip with **Net pay** only; choose **View details** to inspect one payslip's lines, masked bank digits and **Open payslip PDF** (when a file is attached) on demand.
  - **AI anomaly flags** lists any flags for the run, each labelled **AI suggestion — a person decides**, with the flag kind, severity (**Info**, **Warning** or **Critical**), resolution (**Open**, **Confirmed issue** or **Dismissed**), **Reasons**, and who resolved it when decided. On each **Open** flag, staff with permission to run payroll see **Confirm issue** and **Dismiss** (which opens **Dismiss AI anomaly flag** with a required **Review note**). The **AI suggestion — a person decides** label remains visible.
- **Filings & bank files** appears for payroll roles (and filing managers, who see statutory filings only):
  - **Statutory filings** shows each filing's kind, status (**Draft**, **Generated**, **Submitted**, **Accepted** or **Rejected**), **Period**, **Country**, **Created** time, **Submitted** time, **Reference** and **Rejection note** when present.
  - **Bank payment files** shows metadata only — pay run period, format (**CSV**, **Fixed width** or **XML**), status (**Generated**, **Downloaded**, **Confirmed paid** or **Cancelled**), payment count, total amount, **Created** time and **Downloaded** time — never file contents or bank account numbers.

## Appraisal & development

Open **Appraisal & development** from the menu. Staff can see their own goals, observations shared with them, reviews and certifications. Families and learners receive **No access** if they open the page address.

Goals, observations, reviews, courses and certificates start with the latest.

- **Goals** lists each goal with its status, due date and appraisal cycle when available. Select **Add goal**, enter a title, and optionally choose a **Due date (optional)** and an open **Appraisal cycle (optional)**. If you have several employments, use **Employment** to choose one. When your appraisal still needs to be set up, the tab shows **You can add goals once your appraisal is set up.**
- **Observations** shows when an observation took place, who observed, its focus, ratings and sharing status. Select **View details** to read the comments. Select **Acknowledge** on a shared observation about you to confirm receipt.
- **Reviews** shows each review with its reviewer, status, overall rating and any completion or sign-off dates. Select **View details** to read **Self-review comments** and **Manager comments**. During an open cycle, use **Write self review** to enter your comments and **Submit review** to save them. When your review is completed, select **Sign off** and confirm.
- **Development** shows **Certifications**, including the issuer and dates. **Expires soon** marks certifications due to expire within 60 days. Staff with access to the course catalogue also see **Professional development courses** and their providers, formats, hours and dates.

Appraisal managers start at **Pick a staff member**. Use **Staff member** to open that person's appraisal records. Managers with staff directory access can select staff by name and view their goals, observations, reviews and certifications. Managers without staff directory access can select staff who have goals or reviews. The picker shows labels such as **Staff 1** when a name is unavailable. Staff directory access is required to see observations and certifications. The course catalogue is available to managers with catalogue access. Managers can see appraisal cycle dates and deadlines in **Reviews**.

- Select **Add goal** to make a goal for the selected staff member. Choose **Agree** or **Drop** on a draft goal. On an agreed goal, choose **Achieved**, **Partly achieved**, **Not achieved**, or **Drop**. Confirm when dropping a goal.
- Use **Record observation** for another staff member. Enter the observation time and focus, optionally use **Add rating** for each criterion and enter comments, then select **Save**. Select **Share** on an observation you recorded to share it with the person observed.
- If you are the assigned reviewer and the review is at **Manager review**, select **Write manager review**, enter comments, select an **Overall rating**, and select **Submit review**.
- The detail panels show **AI suggestion — a person decides** when a suggestion is available, along with its reasons and decision status. Select **Accept** or **Reject** on a pending suggestion. The decision is recorded separately from goals, ratings and review text.

Previously loaded goals, cycles, courses and certifications can be viewed offline. The observation and review records require an internet connection and display **Connect to see this** while offline. Saving changes requires an internet connection. If a record changed after you opened it, the page shows **This record changed. Refresh and try again**.

State as of 2026-12-08.

## Inventory & assets

Open **Inventory & assets** from the menu. Staff with inventory access can view stores, stock levels, recent movements, the asset register, stock counts and asset audits. Families and learners receive **No access** if they open the page address.

Use **Store** to filter by a single store or keep **All stores** selected.

- **Stock** shows **Stock levels** per store with the item unit, on-hand quantity and reorder level. **Below reorder level** marks items below their reorder threshold; they come first. **Recent movements** lists, the newest first, receipts, issues, transfers, adjustments and count corrections.
- **Assets** lists the **Asset register** in order of the tags; choose a **Category** or a **Status**, such as **Under repair**, to see only those. It shows each asset's tag, category, status, location, custodian, purchase date and purchase cost. Select **View details** to see depreciation settings, residual value and disposal date when applicable. When the viewer does not have staff directory access, custodians are shown with numbered labels such as **Staff member 1**.
- **Counts & audits** lists **Stock counts** for the chosen store and **Asset audits** across the institution. Select **View details** on a count to inspect **Count lines** or on an audit to inspect **Audit lines** and each asset's check result.

Inventory managers can make these changes.

- In **Stock**, select **Record movement**, choose a store, item and movement type, and enter the quantity and date and time. Choose the destination for a transfer or the receiving staff member for an issue. Give a **Reason** for an adjustment.
- Under **Reorder suggestions**, each suggestion shows **AI suggestion — a person decides**, the suggested quantity and the reasons. Select **Accept**, **Edit quantity** or **Reject**, then **Confirm**. The decision does not raise a requisition.
- In **Counts & audits**, select **Plan count** and choose the store and date. Managers can **Cancel count** before submission. A manager other than the person who submitted the count can **Approve** it to apply corrections to stock levels.
- In an asset's **View details** panel, select **Change status**. To dispose of an asset, enter the disposal date and confirm. A disposed asset's status is final. Managers also see **Depreciation** snapshots here.

Staff with permission to record stock counts, including inventory managers, can **Start** a planned count. Open **View details**, select **Record count** and choose an item. Enter the **Counted quantity** and add a **Count note** if the counted and expected quantities differ. Once all entries have synced, select **Submit** and **Confirm**.

Previously loaded information is available offline. **Record movement** and **Record count** can queue entries while offline. **Queued — sends when you are back online** confirms that an entry is waiting to sync. You can switch tabs while entries are queued. Wait for a count's entries to sync before you submit that count. Planning, starting, submitting, approving and cancelling counts, deciding on reorders and changing asset status require a connection. Those actions display **Connect to save** while offline.

## Substitute & cover

Open **Substitute & cover** and use **Cover date** to see the day's **Cover requests** and **My cover**. Select **View details** on a request to see each period, who is covering it, the assignment status and whether the substitute was notified.

Under **My cover**, select **Mark done** after you cover a period. Offline, the screen shows **Queued — sends when you are back online** and syncs the change when you reconnect. Previously loaded cover information is available offline.

Staff with cover management access see suggested substitutes under **Cover proposals**. Each is labelled **AI suggestion — a person decides** and shows the candidate's rank and reasons. Select **Accept** to use the suggestion, **Override** to choose another staff member, or **Assign by hand** for an open period without a pending proposal. When the staff directory is unavailable, **Override** offers other staff named in the request's proposals and **Assign by hand** is disabled. Review your choice and select **Confirm**. For an assigned period, select **Notify** once to flag the assignment as notified in the demo, or select **Cancel assignment** and **Confirm** to reopen the period. These management actions require a connection.

In **Load & rules**, choose a week using **Week starting** to see each staff member's cover periods and minutes. **Fairness rules** lists cover limits, protected free periods and any staff excluded from cover.

State as of 2026-12-08.

## Procurement & vendors

Open **Procurement & vendors** from the menu. Staff with procurement access can view approved **Vendors** (name, code and status; no vendor contact details) and their own **Purchase requisitions**. Families and learners do not see a menu entry and receive **No access** if they open the page address.

- **Requisitions** lists **Purchase requisitions**, those that wait for a decision first, and below them the **Vendors**. It shows each requisition's number, purpose, status and submission timestamp. Select **View details** on a requisition to see its **Requisition lines** with requested quantities and estimated costs.
- If you have permission to request purchases, select **New requisition**. Enter the purpose, currency and at least one line with its description, quantity and estimated unit cost. You can link a stock item if you have inventory access. **Save** creates a draft and opens its details. Select **Submit** and confirm to send it for review. You can also select **Cancel requisition** on your own draft or submitted request.
- Procurement managers see all institution requisitions. Inside a requisition's detail panel they also see **Vendor quotes** and the **AI quote comparison** — marked **AI suggestion — a person decides** — with ranked quotes, the recommended quote, any chosen override, plain-language reasons and the decision status.
- A procurement manager can **Approve** or **Reject** a submitted request from another staff member. Rejection requires a reason. For an approved request, choose **Record quote**, pick an active vendor and enter the quote details and a price for each line. The saved quote shows the calculated total. For a pending AI comparison, the manager confirms **Accept recommendation**, **Choose another quote** or **Reject recommendation**. The choice is saved on the comparison without creating a purchase order.
- On an approved requisition with no current order, choose **Raise order** and confirm the quote. If you accepted or overrode the AI recommendation, the order uses that choice. With no comparison or a rejected recommendation, pick a valid quote from an active vendor. A pending comparison must be decided first. The new draft opens in **Orders & receipts**.
- Orders whose goods are still to come, and invoices that need a check or a payment, come first in their lists; then the newest. Long lists show 25 on a page.
- In **Orders & receipts**, procurement managers can select **View details** to see **Order lines** and **Goods receipts**. Use **Issue order** and confirm to send a draft to the issued stage. Use **Cancel order**, enter a **Cancellation reason**, and confirm to cancel a draft or an issued order with no receipts.
- On an issued or partially received order, a manager with inventory access can select **Record receipt**. Choose an active **Store**, enter the receipt date and time in the institution's time zone, and enter quantities up to the amount **Outstanding** for each line. Add a rejection note when you accept fewer units than were delivered. Accepted stock items are added to the chosen store's stock.
- In **Invoices & matching**, procurement managers can select **Record invoice**, pick an issued, partially received or received order, and enter the invoice number, dates, tax, and the invoiced quantity and unit price for each line. The saved invoice shows **Subtotal**, **Total** and the **3-way match** against the order and accepted receipts. Procurement managers and invoice matchers can select **Approve invoice** and confirm once the result is **Matched**. They can also use **Reject invoice** and enter a **Rejection note** on a received, matched or mismatched invoice.

Previously loaded procurement records can be viewed offline. Procurement actions require a connection and show **Connect to save** when offline.

State as of 2026-12-10.

## Facilities & bookings

Open **Facilities & bookings** from the menu. Staff and learners with booking access can see their own room bookings. Learners have access to the **Bookings** tab. Facilities managers can see all bookings at their institution. The page shows **No access** when booking permission is missing.

- **Bookings** shows the room, purpose, start and end times in the institution’s time zone, attendee count when recorded, and booking status. Rejected bookings show the reason for rejection. Requests come first, then the next booking, and past ones at the end.
- **Maintenance** shows the tickets you reported if you have permission to report issues. Facilities managers see all tickets at their institution. Open tickets come first, the most urgent at the top. Select **View details** to read the description and see how many photos are attached.
- Facilities managers can also see **AI triage** in a ticket’s details, including the suggested category and priority, reasons, and decision status. Each suggestion is marked **AI suggestion — a person decides**.
- **Plans** is available to facilities managers. It shows the room or **Asset**, maintenance frequency, next due date, last completion date when recorded, and whether the plan is active.
- Staff who may book rooms select **Request a booking**, choose a **Room**, enter the **Purpose**, **Starts** and **Ends** in the institution's time zone and, if known, the **Number of people (optional)**, then select **Save**. The booking is **Requested** until a facilities manager confirms it. A room that is already booked or timetabled at that time shows **This room is already booked or timetabled at that time.**
- You can **Cancel booking** on your own requested or confirmed booking before it ends. Facilities managers can **Confirm booking**, **Reject booking** with a **Reason for rejecting**, and cancel any booking. The room is checked again for clashes before it is confirmed.
- Staff who may report problems select **Report a problem** on the **Maintenance** tab, choose a **Room** or describe the **Place**, pick a **Category** and **Priority**, describe **What is wrong?** and select **Save**. This works offline: the report shows **Saved on this device — sends when you are back online** and is sent once when you reconnect.
- Facilities managers open a ticket's details to **Assign** (or **Reassign**) it to a staff member, **Start work**, **Put on hold**, **Resolve** it with a note on **What was done**, and **Close ticket** once resolved.
- On a pending **AI triage**, a facilities manager chooses **Accept suggestion**, **Edit and accept** (choose the category and priority) or **Reject suggestion**. Only the ticket's category and priority change; nobody is assigned and nothing is closed.

Previously saved information is available offline. A status note appears when the device is offline. Every action except **Report a problem** needs a connection and shows **Connect to save** offline.

## Labs, workshops & equipment

Open **Labs, workshops & equipment** from the menu if you can view laboratory records. Families and learners do not have access.

- **Safety & equipment** shows the **Safety log**, **Room risk checks** with the result of each check, and **Equipment calibrations** with their results and due dates. Staff with view-only access can also see **Competencies** here.
- Staff who record or manage practical training can open **Practical sign-off**. Choose a **Learner** to see their entries, required sign-offs and hours where applicable. **Complete** marks a competency whose requirements the learner has met.
- Choose **Record entry**, select a **Competency**, and enter the **Start** and **End** in the institution's time zone. You can add an **Asset (optional)** and a **Note (optional)**. Select **Save** to submit the entry.
- The entry supervisor or a lab manager can select **Sign off** or **Reject** on a **Submitted** entry. To reject one, enter a **Rejection note** and select **Confirm rejection**. The note appears on the rejected entry.

Previously loaded records are available offline. **Record entry** and **Sign off** show **Queued — sends when you are back online** after saving offline. Rejecting an entry requires a connection and shows **Connect to save** while offline.

## Service desk & grievances

Open **Service desk** to see the requests you raised under **My requests**. Open **View details** to read the request and its activity. Due dates use the institution’s time zone.

- Choose **Raise a request**, select a **Kind**, and enter the **Subject** and **Details**. For a **Request**, also choose a **Service**. A **Grievance** can be sent with **Raise anonymously**. Only service desk managers can see anonymous grievances, and the requester’s name is not saved with them.
- You can **Add comment** on your own active requests if you have permission to raise requests. You can **Withdraw request** while it is **Open** or **Waiting**. Confirm to withdraw it.
- Managers can open **All requests**, **Assign** a staff member, **Change status** and set **Comment visibility** to **Internal only**. Assignment requires access to the staff directory.
- Each **AI suggestion — a person decides** badge marks a suggestion for a manager to review. Choose **Accept** or **Reject**, or choose **Edit** to revise an **Answer draft**, then **Confirm** to record the decision. Grievances have no AI suggestions.

While offline you can view previously loaded requests and activity. Requests and complaints saved offline show **Queued — sends when you are back online**. Grievances, comments, withdrawals and manager actions require a connection and show **Connect to save** while offline. Closing the form clears an unsent grievance.

Requests that are still open come first, then the newest. The lists show 25 rows at a time; turn pages below them.

## Scholarships & aid

Open **Scholarships & aid** and choose **Applications**. Learners and guardians who can apply see open **Aid programmes** and **My applications**.

- Choose **Apply**, then select the **Programme**, **Learner** and **Academic year**. Add a **Statement (optional)** if needed, then choose **Save draft**. Choose **Submit** when the draft is ready. To take back a draft, submitted application or application under review, choose **Withdraw**, then **Confirm**.
- Staff with read access can view **Aid programmes** and **Sponsors**. Aid managers can open **All applications** and choose **View details** to see **Means tests** and **Eligibility matches**. Documents are shown as a count.
- Aid managers can choose **Start review**, then **Approve** or **Reject**. Rejection requires a **Rejection note**. Choose **Confirm** to record the decision.
- **AI suggestion — a person decides** marks an eligibility match. Read the suggested programmes and reasons before choosing **Accept** or **Reject**. Accepting a suggestion records the manager’s decision. It does not award aid.
- In **Awards & sponsors**, aid managers can view **Awards**, **Renewal checks**, **Disbursements** and summary **Sponsor reports**.

Previously loaded information is available offline. Application submissions and all other changes show **Connect to save** while offline.

## Archive & statutory returns

Open **Archive & statutory returns**. The menu requires archive read access and the institution must have this module enabled.

- In **Archive**, read each record’s kind, subject type, source module, retention state and retention date. Choose **View details** to see **Versions** with the reason, size, media type and recording date.
- Archive managers can choose **Place legal hold**, enter a **Legal hold note** and choose **Confirm**. A hold prevents the retention process from purging the record. Choose **Lift legal hold** and **Confirm** to let the retention policy apply again. A **Crypto-shredded** record shows its state and has no hold controls.
- Staff with permission to manage returns can open **Statutory returns**. In **Return packs**, review the authority, eligible institution types and effective dates. Choose **Start a run**, select the **Institution** and an effective **Return pack**, enter the **Reporting period** and choose **Create draft**.
- In **Return runs**, choose **View details** and **Validate** to see **Validation issues**. A run with errors shows **Needs fixes**. A run without errors shows **Ready**.
- After you submit a ready return to the authority yourself, choose **Record submission**, add the **Authority reference (optional)** and choose **Confirm**. The app sends nothing to the authority. When you receive a decision, choose **Record outcome**, select **Accepted** or **Rejected**, and choose **Confirm**. For a rejection, enter a **Rejection note**. Submitted returns have no edit controls.

Previously loaded information is available offline. All return and legal hold changes show **Connect to save** while offline. The archive shows version information without providing file uploads or downloads.

## Governance & policies

Open **Governance & policies** when your institution has enabled it and your role can read policies.

- In **Policies**, find active policies by code, title and category. Check the current version, its effective date and the next review date. **Versions** shows each version's status, effective date and summary of changes.
- If a version shows **Acknowledgement needed** and your role can acknowledge it, choose **Acknowledge**. When you are offline, **Waiting to send** appears until the app sends the acknowledgement after reconnecting. A completed acknowledgement shows **Acknowledged**.
- Policy managers can choose **Approve version** on a **Draft**, enter **Effective from** and optionally enter a later **Next review (optional)** date. If you can see governance bodies, you can also choose an **Approving body (optional)**. Choose **Confirm** to make this version current and supersede the previous approved version.
- If your role can read governance records, open **Meetings** to see **Governance bodies** and their meetings. Choose **View details** on a meeting to see its **Agenda**, **Resolutions** and approved **Minutes**.
- Governance managers can choose **Schedule meeting**, select a **Governance body**, enter the details and put each agenda item on its own line. After the start has passed, choose **Mark held**. To cancel a scheduled meeting, choose **Cancel**, enter a **Cancellation reason** and choose **Confirm**.
- On a held meeting, choose **Record resolution**, complete the agenda item, number, text, votes and outcome, then choose **Save**. Choose **Approve minutes** and **Confirm** for draft minutes. Where an **AI suggestion — a person decides** appears, choose **Accept**, **Edit** or **Reject**. If editing, enter your **Edited summary** and choose **Save**.

Previously loaded records remain available offline. Meeting changes, decisions on AI summaries, and approvals display **Connect to save** until you reconnect. This screen displays version details for policies and minutes.

## Research & grants

Open **Research & grants** in an institution where research access is enabled. In **Projects**, choose **View project details** to see the research team, a count of student researchers, **Grants** and **Publications**. Staff names appear when your role can resolve them. Managers can also see **Budget lines** with what was budgeted and spent.

- A research manager can choose **Propose project**, enter the details and select one **Principal investigator**. Use **Add team member** to include other active staff. Use **Change status** and **Confirm** to activate, complete or withdraw a project when those choices are available. Completing a project requires an **End date**.
- Choose **Draft grant** on a proposed or active project. Enter the sponsor, currency and requested amount. After submitting the application outside the app, choose **Record submission** and **Confirm**. Choose **Record outcome** to record an award or decline. An award cannot exceed the requested amount.
- Managers and ethics decision makers can open **Ethics**. A manager can **Submit for ethics review** to record an application submission. A decision maker can choose **Decide** when the project is visible and they are outside its research team. Enter **Conditions** when approving with conditions and validity dates for any approval.

Previously loaded records remain available offline. **Connect to save** appears until there is a connection. People submit grant and ethics applications outside the app.

## Accreditation & inspection

Open **Accreditation & inspection** where your institution has enabled access. In **Frameworks**, use **View criteria** to see the criterion hierarchy and supporting evidence. A **Demo** badge identifies a demonstration framework. Readers can see active frameworks, accepted evidence and approved or submitted reports. **File evidence** identifies a file reference without a download.

- Managers can also see draft frameworks, pending or rejected evidence and reports still being prepared. Choose **Link evidence** under an active framework's criterion, select a source you can access, and enter an **Evidence summary**. A person uses **Accept** or **Reject** to decide a proposed link, including any marked **AI suggestion**.
- In **Self-study reports**, choose **View sections**. Managers can **Add section** or **Edit section** while drafting. Use **Mark reviewed** after reading a section. Choose **Send for review**, then **Approve** when every **AI draft** has been reviewed. Choose **Return to drafting** if sections need further edits. Approved and submitted reports are read-only. Any submission to the authority happens outside the app.
- Previously loaded frameworks and criteria remain available offline. Evidence and report text already loaded in the current session stay available until you close or reload the app. **Connect to save** appears when changes need a connection.

## Visitors & gate

Open **Visitors & gate** where your institution has enabled it and your role can see visitors.

- In **Visitors**, see each visitor pass: the visitor's name, kind, purpose, expected time and status (**Expected**, **On site**, **Left**, **Cancelled** or **Denied**). Use **Status** to show one status. An identity document shows only its kind and last four characters. Phone numbers are not shown. If your role manages visitors, choose **Pre-register visitor** to add an expected visit, **Check in** (document kind and last four characters only, plus optional badge number), **Deny** (with a reason) or **Cancel** on an **Expected** pass, and **Check out** on an **On site** pass.
- **Photo** (while connected): on an **Expected** or **On site** pass, people who manage visitors can take or choose one JPEG or PNG photo of up to 5 MB. A photo is optional, so ask the visitor first. A new photo replaces the old one, and **Remove photo** deletes it at once, also after the visit. The browser removes hidden details such as the location before it uploads. Each time someone opens a photo is recorded.
- Old passes and their photos are deleted by themselves, once the shortest retention period under **Compliance** has passed since the visit. The gate log then still shows **Visitor**, without a name. A pass that was never checked out stays until someone does so.
- **Print badge** (while connected) appears on an **On site** pass. Check the badge, then choose **Print badge**: it shows the institution, campus, visitor, organisation, whom they visit, badge number, photo and how long it is valid. It never shows a phone number, an identity document or the reason for the visit.
- Open **Gate pickup** on a registered device. Check the learner and select **Verify collector**. Check the identity of the person in front of you against the authorised guardian you select. Choose **Identity checked, confirm handover** and wait for confirmation from this desk before handing over the learner. If the learner is already collected, the guardian is unavailable or you cannot confirm the outcome, hold pickup and check with the other gates. A bus change or scan never authorises release.
- **Check gates again** refreshes the list. Without a live check, keep the learner with staff. On an already open list, **Record attempted check only** saves an attempt for later sync. It cannot release anyone. Return to **Gate pickup** when online to sync and verify again.
- Investigate an arrival without a class mark or a departure without an out-pass. The waiting warning starts after the last published class ends. There is no overdue warning without a schedule. One collection is allowed for the local school day, even if the timetable changes.
- In **Gate log**, staff who can also see visitor passes can check **Visitor status**. **Inside** shows check-in times. **Awaiting check-in (arrival unconfirmed)** and **Denied** show scheduled windows. A booking does not prove someone is waiting at the gate. Check the last update and use **Refresh visitors** when connected.
- Online, choose **Print register or save PDF** or **Download register in Excel** for all pages matching **Who**. These copies show time, subject type, direction, method and corrections without names, plates or personal identifiers. On a recorded learner arrival, choose **Late slip** and complete the signed paper by hand. A corrected arrival cannot produce a slip. A slip never authorises collection.
- If your role records at the gate, open **Gate log** to see who came in and went out, oldest first, with how each entry was recorded. Use **Who** to show visitors, staff, learners or vehicles. Learners appear as **Learner** without a name. Choose **Record entry** to log a visitor or vehicle passing a gate, or **Correct** on a row to add a correction entry; **Corrects an earlier entry** marks a correction while the earlier entry stays. **Recorded at the desk** marks entries typed by staff.
- If your role records at the gate or verifies pickups, open **Restrictions** to see who the gate must stop and limits on who may collect a learner. **Active only** is on by default; turn it off to see restrictions that have **Ended**. If your role manages visitors, choose **Add restriction** to add a gate restriction (learner-linked restrictions require permission to view learners) or **End restriction** on an active card to set its end date.

Previously loaded records remain available offline. Gate log entries and corrections work offline: they show **Saved on this device — sends when back online** and sync once when your connection returns. Visitor passes and gate restrictions require a connection (**Needs a connection**).

The latest visitors, gate entries and restrictions come first. The lists show 25 rows at a time; turn pages below them. The printed register runs from morning to evening.

## Emergency & safety

Open **Emergency & safety** where your institution has enabled it and your role can view emergencies. When an emergency is active, a notice at the top reads **Emergency in progress** with its mode (**Drill** or **Real**).

- In **Events**, browse drills and real emergencies newest first. Use **Status** and **Mode** to narrow the list. **All campuses** marks an institution-wide event. Choose an event to read its **Broadcasts**, including sent time, channels, audiences, delivery counts, and **From an AI draft** when a message came from an approved AI draft. Guardians and learners see only broadcasts sent to them. If your role manages emergencies, choose **Start event** to start a drill or real emergency (starting a **Real** emergency asks for a second confirmation), and choose **End** or **Cancel** on an **Active** event. If your role sends broadcasts, choose **Send broadcast** on an **Active** event to pick channels, audiences and a message — or **Use a draft** to send an **Accepted** or **Edited** AI broadcast draft for that event. Delivery counts update after dispatch: a person is counted as delivered when any selected channel succeeds, or failed when all attempted channels fail or are suppressed; visitors and panel deliveries stay pending.
- If your role takes the muster roll, open **Muster roll** and choose an **Event** (active event first, otherwise the newest) and **Who** to see the latest status for each person (**Safe**, **Missing**, **Injured**, **Off site** or **Released**) with status totals and assembly points. Learners and staff appear as **Learner** and **Staff** without names; visitors show their pass name only when your role can view visitors, otherwise **Visitor**. On an **Active** event, enter an optional **Assembly point (optional)** and choose **Safe**, **Missing**, **Injured** or **Off site** on each row (**Released** follows a reunification release; injury details belong in the Health centre). **Recorded at the desk** marks entries typed by staff.
- If your role takes the muster roll, open **Reunifications** to see when each **Learner** was released, who collected them (**Guardian**, **Authorised person**, **Staff** or **Transport**) and how staff verified the collector. Learner names are not shown in the list. Choose **Release a child** on an event that is not cancelled to select a learner from the muster roll, their collector (only linked guardians with pickup permission or valid authorised pickups are offered) and how staff verified them.
- If your role manages emergencies, open **Crisis log** to read leadership decisions, updates and actions oldest first. On an event that is not cancelled, use **Add crisis log entry** to append a **Decision**, **Update** or **Action** entry; entries cannot be edited or deleted.
- If your role manages emergencies or sends broadcasts, open **AI drafts** to review suggested **Drill checklist** and **Broadcast message** drafts marked **AI draft**, their **Reasons**, and each draft's **Decision** (**Pending**, **Accepted**, **Edited** or **Rejected**). On a **Pending** draft, choose **Accept**, **Edit** (to change the text and **Save and accept**) or **Reject**. A broadcast draft is only available to send after a person accepts or edits it.

Previously loaded records remain available offline. Starting, ending and cancelling events, muster roll marks and child releases work offline: they show **Saved on this device — sends when back online** and sync once when your connection returns. Sending broadcasts, adding crisis log entries and deciding AI drafts require a connection (**Needs a connection**).

## Health centre

Open **Health centre** where your institution has enabled it and your role can view health records or give medication. A notice at the top reads **Restricted health data — every view is recorded**. Each tab loads only when you open it, and AI assistance is turned off throughout this module. A role that can only give medication sees **Health centre** in the menu and opens only the **Medication** tab.

- In **Visits**, browse clinic visits newest first. Filter by **Patient** (**Learner** or **Staff member**) or turn on **Open only** to see visits that have not closed yet. Each visit shows arrival and departure times, complaint, outcome (**Returned to class**, **Rested**, **Sent home**, **Referred**, **Hospital**, or **Open**), and **Guardian told** time when recorded. Choose **Show assessment** on a visit to read its clinical assessment. Learner names appear only when your role can view learner records; otherwise learners appear as **Learner**. Staff who can record health care can choose **Open visit** to record an arrival and **Close visit** on an open visit to record the departure time, outcome, assessment, and **Guardian notified at** (required when a learner is sent home or to hospital).
- In **Allergies**, filter by **Severity** (**Mild**, **Moderate**, **Severe**, or **Anaphylaxis**) to see each learner's allergen, food allergen tags, reaction, **Emergency plan on file** and **Verified** badges. Anaphylaxis is marked with a warning icon as well as text. Staff who can record health care can choose **Add allergy** or **Edit** on a row while online, attaching an **Emergency plan** (PDF, JPEG or PNG, up to 10 MB; required for anaphylaxis) after selecting a learner, or choosing **Remove** to detach it. Staff who can view or record health care can choose **Open plan** next to **Emergency plan on file** while online to open the plan in a new tab.
- In **Immunisations**, review each learner's vaccine, dose number, date given, source (**Clinic**, **Guardian record**, or **Outside provider**), and **Evidence on file**. Staff who can record health care can choose **Add immunisation** while online and optionally attach an **Evidence file** (PDF, JPEG or PNG, up to 10 MB). Staff who can view or record health care can choose **Open evidence** next to **Evidence on file** while online to open the file in a new tab.
- In **Incidents**, filter by **Injury** (**No injury**, **Minor**, **Needs treatment**, or **Serious**) to see campus health incidents newest first, with place, description, **During an emergency** when linked to an emergency event, and **Guardian told** time. Staff who can record health care can choose **Report incident** while online, optionally linking one of that learner's clinic visits and entering **Guardian notified at** whenever an injury occurred.
- In **Medication**, turn **Active only** on or off to browse medication orders (learner, medication, dose, route, schedule, instructions, dates, storage place, and **Consent on file**). Choose an order to view its **Doses given** log with time, outcome (**Given**, **Refused**, **Missed**, or **Not available**) and notes. Staff who can give medication or record health care can choose **Record dose** on a selected active order; doses are append-only (record a new dose for a correction). Staff who record health care can choose **New order**, fill in the medication details and upload the guardian's consent, which is required. Staff who record health care can choose **End order** on a selected active order and pick its **Last day**; doses after that day are refused.

Previously loaded records remain available offline. Opening or closing clinic visits and recording medication doses also work offline: changes queue on the device (**Saved on this device — sends when back online**) and send once when back online. Adding or editing allergies, adding immunisations, reporting incidents, and attaching or opening emergency plans and immunisation evidence require a connection (**Needs a connection**).

The newest records come first. The lists show 25 rows at a time; turn pages below them.

## Wellbeing & safeguarding

Open **Wellbeing & safeguarding** where your institution has enabled it and your role can view or record behaviour, manage counselling, or manage safeguarding. A notice at the top reads **Restricted wellbeing data — every view is recorded**. Only the tabs allowed by your role appear, each tab loads only when you open it, and AI assistance is turned off throughout this module.

- In **Points**, browse behaviour points newest first and filter by **Kind** (**Positive** or **Negative**). Each entry shows the learner, category, signed points badge, time awarded and optional note. Learner names appear only when your role can view learner records; otherwise learners appear as **Learner**. Staff who can record behaviour choose **Award points** to add positive or negative points (1–50); points are append-only with no edit or delete. Staff who can record behaviour without full behaviour read see **Points you awarded** (only the points they awarded) and a **Report incident** button on this tab.
- In **Incidents**, filter by **Severity** (**Low**, **Medium**, or **High**) to see behaviour incidents newest first with all involved learners, time, place, **Guardian told** time and **Escalated to a case** badge when linked to a safeguarding case. High-severity incidents are marked with a warning icon as well as text. Choose **Show details** on an incident to read its narrative and action taken. Staff who can record behaviour choose **Report incident** (online only); high-severity incidents require a **Guardian notified at** time. Safeguarding leads can choose **Escalate** on an incident that is not yet linked, pick one of its learners, the category and level, and open a linked case; the link cannot be removed.
- In **Counselling**, review counselling sessions newest first with learner, start time, duration, mode (**In person**, **Online**, or **Phone**), and **Follow-up on** date. Choose **Show notes** to read session notes, or see **No notes** when none were recorded. Counsellors choose **Add session** to record a session and **Edit session** on their own sessions to update notes or the follow-up date (online only).
- In **Safeguarding**, filter by **Status** (**Open**, **Monitoring**, or **Closed**) to see cases with learner, category, level (**Concern**, **Early help**, **Referral**, or **Statutory**), status, opened and closed dates, and **Agency reference ends** when an external reference is on file. Choose a case to view its **Chronology** (**Concern**, **Action**, **Meeting**, **Referral**, or **Outcome** entries). Safeguarding leads choose **Open case** to start a case, **Update case** to change level, status or lead on an open case, and **Add chronology entry** to append a dated entry to an open case (all online only). Closed cases show no edit or add controls.
- In **Risk signals**, a fixed notice explains **AI suggestions from attendance and behaviour only. A trained person decides.** The **AI risk signals setting** panel shows whether signals are on or off, who last changed the setting and when, and **PIA on file** (safeguarding leads can choose **Open PIA** next to it). Choose **Switch on** (requires uploading the **Privacy impact assessment** — PDF, JPEG or PNG, up to 10 MB, online only — and confirmation) or **Switch off** (confirmation; hides signals while keeping existing records). Where switched on, each card shows the learner, **AI suggestion** and level (**Watch** or **Elevated**) badges, reasons list, and decision (**Pending**, **Acted on**, or **Dismissed**) with decision date; on pending signals, choose **Acted on** or **Dismiss** and confirm (online only).

Previously loaded records remain available offline. **Award points** works offline (**Saved on this device — sends when back online**) and sends once automatically when you reconnect. All other actions require a connection and are disabled offline with **Needs a connection**.

The lists show 25 rows at a time; turn pages below them.

## Campus card & wallet

Open **Campus card & wallet** where your institution has enabled it and your role can view wallets. Administrators see all wallets, cards and door access taps for the institution; guardians see their children's wallets and cards; learners see their own wallet and card. Each tab loads only when you open it.

- In **Wallets**, filter by **Status** (**Active**, **Frozen**, or **Closed**). Each wallet shows the holder, formatted balance, status badge, and a **Low balance** badge when the balance is below the alert threshold. Learner names appear when your role can view learner records; otherwise learners appear as **Learner** and staff appear as **Staff member**.
  - Wallet managers can select **Open wallets**, choose learners or staff and a currency, and tick one or more people without a wallet; people who already have one are skipped and counted.
- Choose a wallet to view its **Spending limit** (daily and weekly limits or **No limit**, and any **Blocked categories**, or **No spending limit set** when none is on file), **Ledger** (filterable by **Entry kind**, newest first, with signed credit and debit amounts, balance after each entry, **Canteen** / **Store** / **Trip** source, and **Reverses an earlier entry** on reversals), and **Top-ups** (amount, status, payment provider and time).
  - Guardians and wallet managers with top-up access can select **Top up** on an active wallet to record a payment in major units with a **Payment provider** and **Provider reference**.
  - Guardians and wallet managers with spending-limit access can select **Set spending limits** on a learner wallet to set daily and weekly limits (leave empty for no limit) and choose **Blocked categories** (**Canteen**, **Store**, **Trips**, **Events**, **Other**). The weekly limit must be at least the daily limit.
  - Wallet managers can select **Freeze wallet** or **Unfreeze wallet** on open wallets, and **Add ledger entry** to record an **Adjustment**, **Refund**, or **Reversal** (choosing an unreversed entry from the wallet's ledger; existing ledger rows are never edited or removed).
- In **Cards**, view each card's holder, masked label (**Card ending** with the last four digits only), form (**Physical** or **Virtual**), status (**Active**, **Lost**, **Blocked**, or **Expired**), and issue and expiry dates.
  - Wallet managers can select **Issue card** to give a wallet holder without an active card a new card (last four digits, type, optional expiry), and **Replace card** on a **Lost** or **Blocked** card, which issues a new card to the same holder and keeps the old one as it is.
  - Card holders, guardians (for their children's cards), and wallet managers can select **Report lost** on an **Active** card.
  - Wallet managers can select **Block card** on an **Active** or **Lost** card. Blocking a card is permanent and cannot be undone.
- In **Access taps** (wallet managers only), filter by **Result** (**Granted** or **Denied**) to review door and turnstile taps with the card's last four digits, reader, time, result badge and denied reason when denied.
  - Wallet managers can select **Record tap** on a registered device to log a card tap by its last four digits, **Reader ID**, **Result**, and **Denied reason** (when **Denied**).

Previously loaded records remain available offline. **Record tap** also works offline: taps are queued on the device (**Saved on this device — sends when back online**) and sent once when a connection returns. All other actions (**Open wallets**, **Top up**, **Set spending limits**, **Freeze wallet**, **Unfreeze wallet**, **Add ledger entry**, **Report lost**, **Block card**, **Issue card**, and **Replace card**) require a connection and are disabled offline with **Needs a connection**.

The newest cards and the wallets used last come first. The lists show 25 rows at a time; turn pages below them. **Issue card** offers everyone with a wallet who has no card in use.

## Canteen & meal plans

Open **Canteen & meal plans** where your institution has enabled it and your role can view menus. Everyone with menu access sees daily menus; guardians and learners who can pre-order meals also see their children's or their own meal plans and pre-orders; menu managers see all meal plans, pre-orders, till sales and AI demand forecasts. Each tab loads only when you open it.

- In **Menus**, filter by **Service** (**Breakfast**, **Lunch**, **Snack**, or **Dinner**). Daily menus are grouped by date and show active items with their price, category, allergen warnings (**Contains:** followed by the allergens) and diet tags. Menu managers also see unpublished menus marked **Not published yet**, and can **Add item**, **Edit** an item (including switching **Active on menus** off instead of deleting), **Add daily menu**, and **Publish** unpublished menus.
- In **Meal plans**, filter by **Status** (**Active**, **Paused**, or **Ended**) to view the learner, plan name, included services, date range, price and status. Learner names appear when your role can view learner records; otherwise learners appear as **Learner**. Menu managers can **Add meal plan** and change each plan's **Plan status**.
- In **Pre-orders**, filter by **Status** (**Placed**, **Collected**, **Cancelled**, or **Refused (allergy)**) to view the learner, menu date and service, ordered items and status. Guardians and learners who can pre-order can choose **Pre-order** on a published menu dated today or later and **Cancel** a **Placed** order. Placing an order reports only **Pre-order placed** or **Refused — allergy check: ask the canteen** (and refused rows state **Refused: contains an allergen on the learner's record**) without naming any allergen.
- In **Sales** (menu managers only), filter by **Payment** (**Wallet**, **Cash**, or **Meal plan**) to review till sales with the time, buyer (**Learner**, **Staff member**, or **Guest**), line count, total, payment badge and an **Allergy check overridden** badge where staff overrode an allergy check. Staff who can sell at the canteen can **Record sale** for a **Guest** (**Cash** only) or an active campus card chosen by its last 4 digits (**Wallet**, **Cash**, or **Meal plan**). For a learner's card, staff can choose the **Pre-order to collect** while online, which marks it **Collected**. A refused wallet sale says whether a guardian's block, the daily limit or the weekly limit stopped it. When a sale matches an allergy on the learner's record, the till says so without naming the allergy. A severe allergy or anaphylaxis blocks the sale and nobody can override it: choose another item. For a mild or moderate one, ask the nurse or a guardian first, then fill in **Who agreed, and why** and select **Override and save sale**; the reason is never shown in notices or the sales list. If you change the item or the buyer, the check starts again. Sales cannot be edited, but menu managers can choose **Refund or void** while online: **Refund items** gives back some items, and **Void the whole sale** is possible on the day of the sale. Money goes back to the wallet it came from; cash is given back by hand.
- In **Forecasts** (menu managers only), filter by **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review demand forecasts labelled **AI suggestion — a person decides**, showing the menu date, expected portions per item, expected waste, reasons and decision status. Menu managers can **Accept**, **Edit** expected portions, or **Reject** any **Pending** forecast.

Previously loaded records remain available offline. Recording a till sale works offline once the device is registered (**Saved on this device — sends when back online**, sent once on reconnect; if not registered, the button is disabled with **Register this device first**). The allergy check needs a connection, so while offline a learner can buy only items that list no allergens. Every other write action requires a connection and is disabled with **Needs a connection** when offline.

The latest menus and plans come first. The lists show 25 rows at a time; turn pages below them.

## Campus store

Open **Campus store** where your institution has enabled it and your role can view the store. Everyone with store access sees the product catalogue; guardians and learners who can place store orders also see their children's or their own orders; store managers see all orders, till sales and returns, and AI restock suggestions. Each tab loads only when you open it.

- In **Products**, filter by **Category** (**Uniform**, **Books**, **Stationery**, **Kit**, **Sports**, or **Other**). Choose **Show variants** on a product to view its variants, SKUs, prices and **Made to order** badges where no stock item is linked. Store managers can turn on **Include inactive** to view inactive products and variants marked **Inactive**, choose **Add product** or **Edit** to create or update products (using **Active** to deactivate rather than delete), and choose **Add variant** or **Edit** to add variants with a unique uppercase **SKU** and price or update an existing variant's label, price or **Active** state.
- In **Orders**, filter by **Status** (**Placed**, **Paid**, **Ready**, **Collected**, or **Cancelled**) to view the learner (or **For me** when ordered without a learner), item count, total, payment method (**Wallet**, **Online**, or **Pay on collection**), status and collection date where collected. Choose **Show items** on an order to view its ordered variants. Learner names appear when your role can view learner records; otherwise learners appear as **Learner**.
  - Guardians and learners who can place orders choose **Place order**, pick a campus, a learner in their own scope, one or more active items with quantities, and a payment method (**Wallet**, **Online** with a **Provider reference**, or **Pay on collection**). Store managers can also place a **Staff order** with no learner. A **Wallet** payment can be refused by a guardian's spending limit (blocked store purchases, today's or this week's limit); the message names which, and the purchase is not recorded.
  - Guardians and learners can choose **Cancel** on their own **Placed** orders. Store managers can **Cancel** **Placed** or **Paid** orders (a **Paid** wallet order is refunded to the wallet), choose **Mark ready** on **Paid** or **Placed** **Pay on collection** orders, and choose **Mark collected** on **Ready** orders.
- In **Till sales** (store managers only), filter by **Type** (**Sale** or **Return**) to review till entries with the time, line count, total (negative on a **Return**), type badge and payment badge (**Wallet** or **Cash**).
  - Staff with till selling permission on a registered device choose **Record till sale** to record a **Sale** (cash, or **Wallet** when the viewer can also read wallets) or a **Return** against a loaded sale (offering only that sale's items). If this device is not registered, the button stays disabled with **Register this device first**. A **Wallet** payment can be refused by a guardian's spending limit (blocked store purchases, today's or this week's limit); the message names which, and the purchase is not recorded.
  - For a **Wallet** payment, type the **Last 4 digits of the card**: every active wallet is searched, and the holder's name appears. When only one fits, it is chosen for you; when several fit, choose the person by name. Without a connection only the cards and wallets saved on this device are searched. A holder without an active card is found in the **Wallet** list.
  - **Offline till:** till sales and returns work offline. While offline they save on the device (**Saved on this device — sends when back online**) and send once when back online.
- In **Restock suggestions** (store managers only), filter by **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review suggestions labelled **AI suggestion — a person decides**, showing the date, suggested quantity per variant, reasons and decision status. On a **Pending** suggestion, store managers choose **Accept**, **Edit** (adjusting quantities before saving as **Edited**), or **Reject**; once decided, no decision controls appear.

Previously loaded records remain available offline. Every store write except till sales and returns requires a connection (those buttons are disabled offline with **Needs a connection**).

The lists show 25 rows at a time; turn pages below them.

## Transport

Open **Transport** where your institution has enabled it and your role can view transport. Everyone with transport access sees active routes with their ordered stops, active vehicles and daily trips; guardians also see **My children's stops** with their own children's stop assignments, plus their children's boarding scans, vehicle positions and delay alerts on trips. Transport managers see all assignments, inactive routes and vehicles, and AI route suggestions. Each tab loads only when you open it, and trip details load only when you open a trip.

- In **Routes**, filter by **Direction** (**To campus** or **From campus**). Choose **Show stops** on a route to view its ordered stops and scheduled times. Transport managers can turn on **Include inactive** to view inactive routes marked **Inactive**, choose **Add route** to create a route with at least two ordered stops, or choose **Edit** on a route to update its details, active status or stop order (routes are deactivated rather than deleted, and stops still used by learner assignments cannot be removed).
- In **Assign attendance**, enter the school's **Dispatch phone (+ country code)** for the trip. In **My bus duties**, open the trip online before departure to cache the stops and number. Check brakes, doors and the first aid kit. **Submit checks** reports any unchecked item as a defect. Offline checks wait for a connection. The server blocks starting after a reported defect until a passing check arrives.
- **Send SOS** posts to the school's **Bus dispatch** inbox online. This does not call emergency services. Use **Refresh** for acknowledgement. If delivery is uncertain, use **Call dispatch** where a number is configured. The inbox refreshes every 15 seconds while open. Transport managers also need emergency management for SOS or facility management for defects. Another staff member must acknowledge a report.
- For a breakdown, open the running trip online. Under **Breakdown transfer**, check the plate and driver before choosing **Assign replacement**. A trip needs an attendance taker. Only one replacement is supported. The failed bus stays unavailable for the rest of that day. The route keeps its assigned attendance staff.
- In **My bus duties**, load the updated list before going offline. Check the two plates and each person on the replacement bus. Choose **I checked this rider on the replacement bus** for each person present. If anyone is missing, stop and call dispatch. Reconnect with the list open to sync. Late records can add names. The count must be resolved before confirming the bus is empty.
- On the family home page, choose **Pickup today instead of the bus** for the child and route before the outbound route’s first scheduled stop or trip start, whichever comes first. Pickup rights and parental responsibility are required. **Waiting for school confirmation** means the bus plan has not changed.
- In **Transport**, open **Pickup changes today** and choose **Confirm pickup change** online. The change applies to one trip. In **My bus duties**, select **Acknowledge for bus**. At the gate choose **Acknowledge for gate**. Keep those screens open for updates. If offline, a response is missing or the child has boarded, call the bus and gate teams. Check current rights in person before any handover. No acknowledgement authorizes release.
- As a guardian with parental responsibility, open **Transport** and choose **Bus messages** while online. **Boarded** and **Got off** show staff scans. An exit after boarding on a completed inbound trip reads **Reached school**. The time is when staff recorded the scan. Offline records appear after sync. A push notification, if available, asks you to check for an update.
- In **My bus duties**, check **Still on board** and record missing exits. After ending the trip, walk the entire bus before choosing **I inspected the bus and it is empty**. Reconnect to confirm sync. Late scans require another check.
- In class roll call, choose **Check bus arrivals** to see confirmed arrivals from inspected inbound buses. Confirm the learner is in class before marking them present. Bus scans never mark class attendance.
- Under **Trips**, choose **Assign attendance** while connected. Give eligible staff the **Take attendance on an assigned bus** permission at the campus first. Choose a driver, an attendant or a travelling staff member who can mark class attendance. Select an **Attendance taker** and optionally a different **Backup**. Clear both to revoke access. A bus or driver substitution clears both selections.
- Open **My bus duties** on a registered device before going offline. The list is limited to today's assignments. When the trip is running, record each rider's status. Both staff members share the list. Marks show who recorded them. Offline marks are queued and checked again when sent. A second device cannot add the same mark twice on an assigned trip. A disconnected device may keep the last list until it reconnects or the day changes.
- To use a **Student bus leader**, assign an adult attendance taker first. Grant a trusted rider **Mark bus attendance for staff confirmation** for their own records. On the scheduled or running trip select that rider and enter the **Minimum age**. Clear the selection to end the duty. It is off by default on every trip.
- A leader opens **Student bus leader** during the trip to see names and stops and mark boarding or getting off. Open the list before going offline. Send queued marks before the trip ends. Assigned staff open **My bus duties** on a registered device and confirm individual marks online. Student entries alone never count as attendance or authorise a handover.
- In **Trips**, transport managers can choose **Schedule trips** while online. Select an active route, the first and last dates (up to 31 days), a **Bus** and a driver. The school calendar skips holidays and dates outside the year. Every other date is included, even a weekend. If a trip already exists or the bus has too few seats, the whole request stops. Check the totals after saving.
- On a scheduled trip, use **Change bus or driver** to choose both for that day only. Check the missing rider count against **Stop assignments** before departure. Older trips without an original list cannot report changes to it.
- In **Trips**, filter by **Date** or **Status** (**Scheduled**, **Running**, **Completed**, or **Cancelled**) to see trips newest date first, 25 on a page, with the route, vehicle plate, status badge and delay badge where delayed. Transport managers can **Start** or **Cancel** a scheduled trip, **End** a running trip (with optional delay minutes), and **Send delay alert** on a scheduled or running trip. Guardians of the learners on the route get the notice, but not during their quiet hours; the trip details show managers how many it reached. Choose **Show trip details** to review **Vehicle positions** (shown as the closest stop on the route), **Boarding scans** (learner, stop, event and method badges, with **Latest** and **Earlier** badges when a learner has multiple scans on a trip) and **Delay alerts**. On a running trip, crew members with boarding permission and transport managers can choose **Record boarding scan** to record a learner boarding, alighting or absent at a stop on a registered device (scans are never edited or deleted). Learner names appear when your role can view learner records; otherwise learners appear as **Learner**.
- In **My children's stops** (guardians and non-crew roles), view stop assignments returned for your own children with route, stop and valid dates.
- In **Vehicles**, review vehicles in plate order with type, seat count, tracker status (**No tracker** when none is fitted), fitness certificate expiry date (**Expired** when past) and **Inactive** badges for managers. Transport managers can choose **Add vehicle** or **Edit** to manage vehicles (deactivated rather than deleted) and **Assign driver** to assign a driver and optional attendant (the same person cannot be both).
- In **Assignments** (transport managers only), review **Driver assignments** (vehicle plate, driver and attendant, valid dates and **Ended** badges) and **Stop assignments** across the institution. Choose **Assign learner to stop** to add a stop assignment, or **End** on an open assignment to close it today.
- In **Route suggestions** (transport managers only), filter by **Type** (**Reorder stops** or **Delay prediction**) and **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review suggestions labelled **AI suggestion — a person decides**, showing the route, summary, reasons and decision status. On a pending suggestion, choose **Accept**, **Edit**, or **Reject** to record a human decision.

Previously loaded records remain available offline. Boarding scans work offline on a registered device, and transport managers can **Start** and **End** a trip offline: both are saved on the device with the time you tapped and sent once when back online. All other changes require a connection and are disabled offline with **Needs a connection**.

## Hostel & boarding

Open **Hostel & boarding** where your institution has enabled it and your role can view hostel records or request out-passes. Roles that can view hostel records see active blocks with their rooms and the bed allocations returned for their scope (hostel managers across the institution, wardens for their blocks, and learners for themselves). Hostel managers and wardens also see **Roll calls** and their marks. Out-passes and mess subscriptions show for your scope, including guardians for their own children even without block access. Hostel managers also see inactive blocks and rooms and **Allocation suggestions**. Each tab loads only when you open it, and rooms or roll call marks load only when you expand a row.

- In **Blocks & rooms**, filter by **Campus**. Choose **Show rooms** on a block to view its rooms with floor, bed count and **Accessible** badges. Hostel managers can turn on **Include inactive** to view inactive blocks and rooms marked **Inactive**, choose **Add block** or **Edit** to manage blocks and their wardens, and choose **Add room** or **Edit** inside a block to manage rooms (turning **Active** off instead of deleting).
- In **Allocations**, filter by **Status** (**Active** or **Ended**) to review bed allocations newest start date first with learner, block, room, bed, dates and status badge. Choose **Show ended reason** on an ended allocation to view why it ended. Hostel managers can choose **Allocate bed** to assign a learner to an active room and bed, and **End** on an active allocation to close it with a reason.
- In **Roll calls** (hostel managers and wardens), filter by **Block**, **Kind** (**Night**, **Morning**, or **Other**) and **Date** to review roll calls newest first. Choose **Start roll call** to begin a roll call for a block in your scope, and open a roll call to **Mark** each active boarder (**Present**, **Absent**, **On leave**, or **Sick bay**). Roll calls and marks also work offline on a registered device: they are saved on the device and sent once when back online. Earlier marks are never edited or deleted; recording a new mark updates the current status and appears in **Marks** with a **Correction** badge.
- In **Out-passes**, filter by **Status** (**Requested**, **Approved**, **Rejected**, **Out**, **Returned**, or **Overdue**) to review passes newest leave time first with learner, leave and return-by times, collector badge and status badge. Rows show when the learner left and returned at the gate, an overdue pass shows its return-by time, and **Show overdue** lists only overdue passes. Choose **Show details** to view the reason, guardian approval time and decider inside the opened row. Roles that can request out-passes choose **Request out-pass** for a learner in their scope; guardians choose **Approve as guardian** on a requested pass for their child; approvers choose **Approve** or **Reject** on requested passes (a pass for a learner under 18 requires guardian approval first).
- In **Mess**, review mess subscriptions with learner, block, meal service badges, diet tags and dates. Hostel managers can choose **Add subscription** or **Edit** for a boarder with an active bed allocation in the block.
- In **Allocation suggestions** (hostel managers only), filter by **Block** and **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review suggestions labelled **AI suggestion — a person decides**, showing proposed learner-room-bed allocations, reasons and decision status. On a **Pending** suggestion, choose **Accept**, **Edit**, or **Reject**; accepting records the decision only and does not allocate beds automatically (allocate beds in **Allocations**).

Previously loaded records remain available offline, and roll calls and marks can be recorded offline on a registered device. All other hostel changes require a connection. Recording gate departure and return belongs to campus security and is not done on this screen.

When campus security records a matching gate departure or return, the pass becomes **Out** or **Returned** automatically. If the return-by time passes while a learner is out, the pass becomes **Overdue** and urgent push and email notices are queued for the block wardens and guardians.

The lists show 25 rows at a time; turn pages below them.

## Events & clubs

Open **Events & clubs** where your institution has enabled it and your role can view events, clubs and house points. Every viewer sees upcoming and past events, active clubs and house standings. Learners, guardians and staff without event-management access also see **My registrations** with their own registrations and club memberships. Event managers also see draft events, inactive clubs and houses, each event's registrations (including guests) inside the opened event, and **Plan drafts**. Each tab loads only when you open it, and event registrations or club memberships load only when you expand a row.

- In **Events**, filter by **Kind** and **From** / **To** dates (event managers can also filter by **Status** including **Draft**). Each event lists its title, kind, date and time in your institution's time zone, venue, audience, **Free** or ticket price, capacity or **No limit**, and status (**Cancelled** is highlighted). Choose **Show details** to view start and end times; event managers also see **Registrations** with attendee kind, name (or **Guest** name), status, payment method, ticket count and check-in time. Event managers can choose **Add event** or **Edit** to create or update an event (price and capacity cannot change once tickets exist), and use **Publish**, **Complete**, or **Cancel** (with confirmation) for allowed status transitions.
- In **Clubs**, browse clubs in name order with category, leaders, meeting pattern and member limit. Event managers can turn on **Include inactive** to view inactive clubs marked **Inactive**, and use **Add club** or **Edit** (including the **Active** switch) to manage clubs. Choose **Show members** to view memberships returned for your scope (managers across the institution, club leaders for their clubs, and learners or guardians for themselves) with role (**Member**, **Captain**, or **Secretary**), joined date and **Left** badge with date when ended. Event managers and leaders of an active club can choose **Add member** to add a learner and **Leave** (with confirmation) to end an open membership.
- In **My registrations** (shown for non-managers), review your own or your learners' event registrations newest first with event title, attendee, status, payment method and ticket count, followed by your learners' **Club memberships**. Viewers with registration access (or event managers) can choose **Register** for a published event (free events, learner wallet, or online with a provider reference; full free events place the attendee **On the waitlist**) and **Cancel** an open registration (wallet payments note that the payment is refunded to the wallet).
- **Door check-ins (works offline):** Event managers and staff with registration access see **Check in** on registered rows (requires a registered device). Online check-ins confirm immediately; offline check-ins are saved on the device and sent automatically once the device reconnects. Check-ins cannot be undone from this screen.
- In **Houses**, view **House standings** ordered by total points (each house shows its colour swatch alongside its name; event managers can turn on **Include inactive**), followed by **Latest house points** with house, signed points, reason, time and learner name where visible. Staff with house-point access (or event managers) can choose **Award points** to add a new entry, or **Correct** on an existing row to append an opposite-sign correction entry while keeping the original row in the log.
- In **Plan drafts** (event managers only), filter by **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review drafts labelled **AI draft — a person decides**, showing the linked event (or **Not linked to an event**), sections, reasons and decision status. On pending drafts, event managers can choose **Accept**, **Edit** (to change section text before saving), or **Reject**; accepting or editing records the decision only and creates nothing automatically.

Previously loaded records remain available offline. Door check-ins work offline and sync when back online; all other changes require a connection and show **Needs a connection** when offline.

Events to come stand first, the nearest on top; past ones follow. The lists show 25 rows at a time; turn pages below them.

## Sports & athletics

Open **Sports & athletics** where your institution has enabled it and your role can view sports teams, fixtures and training sessions. Every viewer sees active teams, fixtures and results, and training sessions scoped to their role: learners and guardians see only their own or linked learners in squads, match contributions and training attendance, while coaches see their teams in full. Sports managers also see inactive teams and full squads across the institution and can manage teams, squads, fixtures, results, contributions, training sessions and pitch-side attendance. Authorised coaches and health staff with the restricted fitness-record permission also see the **Fitness** tab and can add fitness entries; a sports manager without that permission sees neither the tab nor any fitness control. Each tab loads only when you open it, and match contributions or training attendance load only when you expand a row.

- In **Teams**, browse teams in name order with sport, age group (or **All ages**), gender badge and coaches. Sports managers can turn on **Include inactive** to view inactive teams marked **Inactive**, choose **Add team** or **Edit** to keep team details, active coaches and the **Active** switch (teams are deactivated rather than deleted), and choose **Set squad** to assign learners, optional positions and at most one **Captain**. Choose **Show squad** to view squad members returned for your scope with learner name, position (or **—**) and **Captain** badge, or **No squad members yet** when empty.
- In **Fixtures**, filter by **Team**, **Status** (**Scheduled**, **Played**, **Cancelled**, or **Postponed**) and **From** / **To** dates. Each row shows the team, opponent (with the house name and colour swatch for **House** fixtures), opponent kind, date and time in your institution's time zone, venue, **Home** / **Away** / **Neutral** badge and status. Sports managers can choose **Add fixture** to schedule a match for an active team (choosing a **House** when the opponent type is **House**), **Edit** on a **Scheduled** or **Postponed** fixture to update the time, venue or status (cancelling asks to confirm), and **Record result** on a **Scheduled** fixture to enter final scores (the server computes **Win**, **Draw**, or **Loss**). **Played** fixtures show the score and outcome with no edit or result controls; sports managers can choose **Add contribution** for a squad learner (entries are never edited or deleted), and viewers can choose **Show contributions** to review them.
- In **Training**, filter by **Team** and **From** / **To** dates to view sessions soonest first with team, date and time, duration, focus and coach. Sports managers can choose **Add session** to schedule a training session and **Record attendance** on any session to mark a squad learner (**Present**, **Absent**, **Excused**, or **Injured**). Pitch-side attendance works offline on a registered device (**Saved on this device — sends when back online** and sent once when back online; an unregistered device shows **Register this device first**). Attendance marks are never edited or deleted — a newer mark wins and any earlier mark remains visible under **Earlier marks** when you choose **Show attendance**.
- In **Fitness** (restricted to authorised coaches and health staff with the fitness-record permission), filter by **Learner** to review fitness records newest first with learner, test name, measurement and unit, tested date, note (or **—**) and recorder, and choose **New fitness entry** to record a test measurement (tested date cannot be in the future; entries are never edited or deleted, and values or notes never appear in status notices or page titles).

Previously loaded records remain available offline. Pitch-side training attendance queues offline and syncs once back online; all other write actions require an internet connection and are disabled with **Needs a connection** while offline.

Fixtures and training to come stand first, the nearest on top; past ones follow. The lists show 25 rows at a time; turn pages below them.

## Trips & consent

Institutions of any type can enable **Trips & consent**. Adult learners use **Give consent** online for their own current trip version and can withdraw their decision. A guardian signs for a minor. Confirm the institution has the correct minor status before collecting decisions. A revised trip needs fresh consent. Existing institutions must grant the consent permission to eligible learners.

Open **Trips & consent** where your institution has enabled it and your role can view trips. Every viewer sees trips scoped to their role: trip managers see all trips across the institution (including trips in **Planning**), trip leaders and staff see the trips they staff, and learners and guardians see only trips for their own or linked learners once past **Planning**. Trip managers also see the **AI risk drafts** tab. Each tab loads only when you open it, and trip versions, risk assessments and roll calls load only when you expand a trip.

- In **Trips**, filter by **Status** (**Planning**, **Open for consent**, **Confirmed**, **Running**, **Completed**, or **Cancelled**) to browse trips newest updated first with title, status badge (**Cancelled** highlighted), version number, leader and learner count for your scope.
  - Trip managers can choose **Plan trip** to create a trip and its first version (campus, title, leader, additional staff, learners, departure and return times, destination, itinerary stop and cost per learner), **Edit** on a **Planning** or **Open for consent** trip, and—inside **Show details**—move a trip through its steps (**Open for consent**, **Confirm trip**, **Start trip**, **Complete trip**, or **Cancel trip** with confirmation). Opening consent requires an approved risk assessment for the current version first.
  - Trip managers can also choose **New version** on any trip that is not running, completed, or cancelled, with a required change summary. Saving a new version asks guardians for consent again (earlier consents no longer count, and a confirmed trip returns to **Open for consent**).
  - Inside **Show details**, trip managers and assigned trip staff see **Journey attendance checkpoints** for the current trip version. Trip managers can choose **Plan checkpoints** before the trip starts to set ordered counts (**Departure**, **Bus boarding**, **Rest or meal stop**, **Activity**, **Return**) with place names (never coordinates) and trip **Helpers**. Once confirmed or running, trip staff and managers mark learners, staff and helpers **Present** or **Missing** (works offline and syncs later) and open **Printable list** as a paper backup. Marks waiting to sync count on this device straight away and show **Pending**. A trip starts only when its current version has a **Departure** checkpoint and that checkpoint is cleared; a new trip version needs a new plan and count. Clearing a checkpoint with **Clear departure** requires everyone to be confirmed present, or the trip leader to record named exceptions and a **Leader exception reason**. Choose **Show exception reason** online to view a recorded reason.
  - Inside **Show details**, trip managers and the trip leader can open **Buses and groups** to choose **Set up buses & groups** and **Place** learners, staff and helpers onto buses (checking seat limits and locking moves between a bus's departure count and its next count). Journey checkpoints then show totals per bus and group while keeping one union total for the leader. Use **Show bus or group** to see only the people you count. With **Student leader** on a bus, choose a learner on that bus and a **Minimum age**, or **End duty**. That student then sees **Student bus leader list** in the trip and marks **Boarded** or, at later stops, **Got off** provisionally until staff on that bus choose **Confirm mark**. Families see only their own child's bus and group labels.
  - On an **Overnight** trip, trip managers and assigned trip staff see **Overnight stays** inside **Show details** (never shown to families, learners, unassigned staff or drivers). Managers and the trip leader choose **Set up rooms and duty** to add learner and staff rooms (learners and staff never share a room) and assign **Night duty staff** per local night, then **Assign or move room** (moving a room from a later night requires a fixed **Reason for room change** and leaves earlier nights unchanged). Warning badges show nights without duty staff, learners without a room and checks not done. Night duty staff, the trip leader and managers record **Night check** and **Morning check** room by room (working offline and syncing later), also for people under **No room yet**, and then choose **Clear this check** (with someone missing, only the trip leader can, with a reason), and can choose **Print room list** for a paper backup containing names and rooms only.
  - Inside **Show details**, trip managers and assigned trip staff see **Joining, leaving and missing** (never shown to families or learners). Choose **Record movement** to record **Not travelling**, **Joined on the way**, **Handed over**, **Taken to hospital** (with an **Accompanying staff member** and no medical details), or **Returned to trip**; later counts update automatically, also while a movement still waits on this device, and earlier counts stay unchanged. Once the bus has left, a counted learner can leave only by **Handed over** or **Taken to hospital**. **Handed over** requires a live connection so pickup rights and court restrictions are checked on the server (adult learners may leave on their own word recorded by staff); joining, hospital and return work offline. When any count marks a person **Missing**, **Missing learner response** opens automatically (including offline from the device clock) showing the last confirmed point and time, **Agreed steps**, **Staff call list** and the per-trip **Escalation timer (minutes)** (5–120, default 15). One staff member chooses **Take family call** and **Mark family called**, and closes the case with **Mark found** (which never changes earlier **Missing** marks without a new mark) or **Hand over to emergency**. After the timer reaches zero, staff with emergency management access see **Start emergency** / **Link active emergency** requiring two confirmations (nothing starts automatically); other staff see whom to call.
  - Inside **Show details**, trip managers and assigned trip staff see **Long journeys and hired buses** (never shown to families or learners). Trip managers configure the institution's **Driving rules** (maximum continuous driving, minimum break, daily limit and the **Rule source** — no limits are assumed by default), choose **Plan stops and drivers** on a bus to pick the **School vehicle**, add **Rest stop**, **Meal stop** and **Driver change** stops (tick **Count everyone at this stop** to add a count in time order), and add driving periods for the **Main driver** and **Relief driver** (overlapping times across buses or daily school bus runs are blocked). For hired vehicles, managers choose **Record hired bus** to record the company, registration plate, seats, hired driver name and phone, school contact phone, and the five required vehicle papers (**Registration**, **Insurance**, **Permit**, **Fitness**, and **Driver licence**, storing only the last 4 characters and expiry date covering the return date). A hired bus with missing or expired papers, a school vehicle whose fitness certificate ends before the return, or a bus with no vehicle chosen blocks departure clearance and starting the trip. Managers and trip staff can choose **Show driver contacts** (online only, recorded in the audit log, never stored on the device) and **Print driver sheet** for a learner-free sheet listing only the bus, destination, times, stops, school name and school contact phone.
  - Inside **Show details**, trip managers and assigned trip staff see **Ready to leave**. The items under **Safety** must be done before **Confirm trip** and **Start trip** work: approved risk check for this plan, consent of every traveller, active leader and staff, bus places and checks, driving hours, night duty and rooms. The **Other items** (cost, school phone number, groups) never stop the trip. If a learner has no consent, choose **Record movement** and **Not travelling**, or wait. **Not checked** beside the driving hours means no driving rule is saved. Trip staff see that a cost is open, not whose.
  - Guardians see **Counts of your child** inside **Show details**: when their child left school, reached the place and was back at school, with the time of the count. A push message says only that there is news in Trips. Nothing is sent when a child is missing, handed over or in hospital; staff call the family. Families of adult learners get no messages.
  - On an **Events** record, an away or neutral **Sports** fixture, or an **Exams** record, staff who can manage trips and read that module see **Plan the journey** (hidden when Trips or the source module is switched off). Choosing it opens **Plan trip** prefilled with the registered non-cancelled learners, squad members, or valid hall-ticket holders — nothing is created until you check the details and choose **Save trip**, and normal risk assessment, consent, payment and count rules still apply (event registration, squad membership or a hall ticket is not trip consent). You can also choose **Occasion** (**Trip**, **Outside event**, **Away match**, **Exam away**, **Camp**, or **Industrial visit**) directly in **Plan trip**. Inside **Show details**, **Linked occasion** shows anyone added or removed in the source since the trip was saved (with **Update learners from source** while planning or open for consent) and warns if the source was cancelled without cancelling the trip automatically.
  - In **Attendance**, teachers on an open roll call can choose **Check days away** beside bus arrivals to see **Away with the school — suggested: Excused** for learners on a running or completed trip covering that session in the campus time zone who have current consent and were confirmed present at the last count (learners without consent, not travelling, handed over, at hospital or missing are not suggested, and a period before departure or after return gives no suggestion). Suggestions never write or replace a mark and show no destination, health, consent or payment details; the teacher marks **Excused** themselves.
  - Inside **Show details**, view the **Current version** (destination, departure and return times in your institution's time zone, **Overnight** badge when applicable, cost per learner or **Free**, change summary and ordered **Itinerary** stops), **Earlier versions** with their change summaries, **Risk assessments** (visible to managers and trip staff; managers can choose **Add risk assessment** and **Approve** on an unapproved assessment), and **Roll calls** (point, time, who took it and each learner's mark: **Present**, **Missing**, or **With guardian**, scoped to your access).
    - On a **Confirmed** or **Running** trip, the trip leader (with roll-call access) can choose **Show medical summary** inside **Show details** to view shared allergies and active medication for learners whose guardians agreed to share them on the trip's current version, available only on the trip's dates. Learners without shared consent are not listed, so a missing learner does not mean they have no allergy. Each view is recorded, and choosing **Hide medical summary** clears it from the screen. Viewing the summary requires a connection and is never stored on the device.
  - On a **Running** trip, trip managers and assigned trip staff with roll-call access can choose **Take roll call** to record a headcount at a checkpoint. Roll calls work offline once the device is registered: when offline, the roll call is saved on the device and sent once when back online. Roll calls cannot be edited or deleted.
- In **Consents**, filter by **Trip** to view consent decisions oldest first with trip, version, learner, decision (**Given**, **Refused**, or **Withdrawn**), signature method (**Portal**, **OTP**, or **Paper scan**), time and **Medical note shared** when enabled. Guardians can choose **Give consent** for their own learners on an **Open for consent** or **Confirmed** trip (and choose whether to share the learner's medical note with the trip leader), or **Withdraw consent** on a given consent for the current version. Trip managers can select an **Open for consent** or **Confirmed** trip and choose **Record paper consent** to pick the learner, linked guardian, decision, whether **Medical note may be shared**, and upload a scan of the signed paper form (PDF, JPEG, or PNG, up to 10 MB). On a **Paper scan** consent row, trip managers can choose **Open scan** to view the stored scan in a new tab through a short-lived link that expires after a few minutes. Recording and opening paper scans require a connection; scans are never stored on the device.
  - When the plan has changed, **Give consent** shows the old and the new dates, destination, stops and cost side by side. Trip managers and trip staff who choose a **Trip** also see **Consent by plan version**: who has not answered and who said no, for each version.
- In **Payments**, filter by **Trip** to view trip payments newest first with trip, learner, amount, method (**Wallet**, **Online**, or **Waived**) and time. Trip staff without manager access see an empty list. Guardians can choose **Pay** for their own learners on an **Open for consent** or **Confirmed** trip (from the campus **Wallet** or **Online** with a payment reference). Trip managers can choose **Waive payment**. When a trip is cancelled, trip managers can choose the trip and select **Refund wallet payments**: each family's money goes back to the learner's wallet, and the payment shows **Refunded**. Online payments are refunded with the payment provider.
- In **AI risk drafts** (trip managers only), choose a **Trip** and optionally filter by **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review AI-suggested risk drafts newest first, each clearly labelled **AI draft — a person decides** with hazards, controls and reasons. On a **Pending** draft, trip managers can choose **Accept**, **Edit and accept**, or **Reject**. Accepting or editing creates an unapproved risk assessment—a person must still approve it separately on the trip before opening consent.

Previously loaded records remain available offline, except the **Medical summary**, which is online only and never stored on the device. Taking roll calls works offline on a registered device; all other actions require a connection and are disabled while offline.

The newest answers and payments come first. The lists show 25 rows at a time; turn pages below them.

## Placement & careers

Open **Placement & careers** where your institution has enabled it and your role can view placements. Every viewer sees recruiters and drives scoped to their role: placement managers see all recruiters (including **Blocked** recruiters) and all drives (including **Draft** drives), while other viewers see only active recruiters and drives past **Draft**. Applications, offers and guidance sessions are scoped to placement managers, the counsellor who ran a session, and the learner. Each tab loads only when you open it, and offers load only when you expand an application.

- In **Drives**, filter by **Status** (**Draft**, **Open**, **Closed**, or **Completed**) and **Recruiter** to browse placement drives in the server's order with title, recruiter name and sector, mode (**On campus**, **Virtual**, or **Off campus**), status, opening and closing times in your institution's time zone, roles, selection rounds in order, annual CTC range (or **Not disclosed**), and eligibility. The system checks only the programme: a learner who is not enrolled in one of the drive's programmes sees **This drive is not open to your programme.** when they apply, and **All programmes** means everyone can apply. The minimum grade, active backlogs and graduation years are marked **Checked by the placement team, not the system:**. Choose **Show details** to view the recruiter's business contact name and email. Placement managers can **Add recruiter**, **Edit** or **Block** recruiters (recruiters are never deleted), **Add drive** for active recruiters, **Edit** drives while **Draft** or **Open**, and move each drive to its next step (**Open drive**, **Close drive** with confirmation, and **Complete drive**). Learners with apply access can choose **Apply** on an **Open** drive they have not applied to yet and upload their **Résumé (PDF)** (PDF only, up to 5 MB) to send their application.
- In **Applications**, filter by **Drive** and **Status** (**Applied**, **Shortlisted**, **In rounds**, **Selected**, **Not selected**, or **Withdrawn**) to view applications with drive, learner, status and round progress (**Round … of …**). Placement managers can record round outcomes (**Shortlist**, **Advance to next round**, **Selected**, or **Not selected** with confirmation — every selection decision is made by a person, never the AI), **Make offer** on a **Selected** application (optionally attaching an **Offer letter (PDF)**, up to 5 MB), and **Revoke** an **Offered** offer after expanding **Show offers**. Learners with apply access can **Withdraw** their own active application and **Accept** or **Decline** their own **Offered** offer. Placement managers can choose **Open résumé** on any application and **Open offer letter** on any offer that has one attached; learners can open their own résumé and offer letters. Teachers and guardians cannot open placement files. Download links open in a new tab and expire after a few minutes — if a link expires, choose the button again for a fresh link.
- In **Guidance**, browse career guidance sessions newest first with learner, counsellor, time, topic and next step. Sealed session notes stay hidden until you choose **Show notes**. Placement managers can **Add session** and **Edit** notes or next steps on sessions they ran as counsellor.
- In **AI advice**, every item is clearly labelled **AI suggestion — a person decides**. **Résumé reviews** shows a learner's own AI résumé advice (linked drive or **General**, suggestions by section and reasons; empty for staff). Learners with apply access can choose **Ask for a résumé review** (general or for one of their own applications; daily limit applies). **Job matches** shows matches a person has **Shown** to a learner, or all matches (**Pending**, **Shown**, or **Dismissed**) to staff who decide matches, with worded match band (**Strong**, **Possible**, or **Weak**), reasons, decision and decider details (or **Not decided**). Staff with match-decision access choose **Show to learner** or **Dismiss** on **Pending** matches — nothing is decided without a person's click.

Every write and file action in **Placement & careers** is online only; when offline, action and file buttons are disabled and show **Needs a connection**.

The lists show 25 rows at a time; turn pages below them.

## Internships & apprenticeships

Open **Internships & apprenticeships** where your institution has enabled it and your role can view internships. Managers see all internships across the institution, faculty mentors see the internships they mentor, and learners see only their own. Each tab loads only when you open it.

- In **Internships**, filter by **Status** (**Planned**, **Active**, **Completed**, or **Terminated**) and **Kind** (**Internship**, **Apprenticeship**, or **Industrial training**) to view internships in the server's order with learner, host, role, kind, status, start and end dates in your institution's time zone, faculty mentor, required hours, credits, monthly stipend (or **Unpaid**), and any termination reason. Choose **Show details** to view the workplace supervisor's name and email, the approved logbook hours out of the required hours, and any hours still waiting for approval; reaching the required hours does not complete the internship. Internship managers can choose **Add internship** to set up a placement, **Edit** on a **Planned** or **Active** internship, **Start** a **Planned** internship, **Complete** an **Active** internship, or **Terminate** a **Planned** or **Active** internship with a required reason (internships are never deleted).
- In **Logbook**, filter by **Internship** and **Status** (**Draft — only you can see this**, **Submitted**, **Approved**, or **Returned**) to view weekly logbook entries in chronological order with week starting date, hours, status and approval time. Draft weeks are visible only to the learner who wrote them. Choose **Show entry** to view the recorded tasks, learning reflection, and any supervisor comment on a **Returned** week. Learners on an **Active** internship can choose **Write week** (or **Edit** on a **Draft** or **Returned** week) to record tasks, learning and hours for a Monday week start and choose **Save draft** or **Submit**; this works offline once the device is registered (**Saved on this device — sends when back online**). Managers and mentors with approval access can choose **Approve** or **Return** (with a required comment) on a **Submitted** week.
- In **Reviews**, filter by **Internship** to view employer reviews with stage (**Mid-point** or **Final**), submission channel (**Portal link** or **Mentor entry**), submission time, criteria ratings worded as **… of 5**, hire recommendation (**Yes**, **No**, or **Not stated**), and comments. Managers and mentors can choose **Enter employer review** on an **Active** or **Completed** internship that does not yet have a review for that stage; the form records the review as entered by the mentor as the employer gave it (portal links are not issued from this screen).
- In **AI summaries**, filter by **Internship** and **Decision** (**Pending**, **Accepted**, **Edited**, or **Rejected**) to review AI-generated summaries of logbook weeks for managers and mentors. Every summary is labelled **AI suggestion — a person decides** and shows the weeks covered, summary text, reasons, decision, and decider details (or **Not decided**). Managers and mentors with approval access can choose **Review summary** on a **Pending** summary and explicitly choose **Accept**, **Edit and accept** (with updated text), or **Reject** — nothing is accepted automatically. Learners see **No summaries to show**.

When offline, **Showing saved data** appears and previously loaded data remains readable from the device cache. Learners can still write and edit weekly logbook entries offline (queued on the device and sent once when back online); all other write actions require a connection and show **Needs a connection**.

The lists show 25 rows at a time; turn pages below them.

## International & mobility

Open **International & mobility** where your institution has enabled it and your role has restricted access to view international records. Only authorised staff can open this screen; teachers, learners, and guardians do not see the menu entry and see **No access** if they visit the page directly. Opening profiles or visas, and every change made on this screen, is recorded in the audit log. Each tab loads only when you open it.

- In **Learners**, filter by **Sponsor** (**Self**, **Family**, **Scholarship**, **Employer**, or **Government**) to view international learner profiles with learner name, nationality (and second nationality where recorded), sponsor, arrival date, and passport shown only as **Passport ending …** with its expiry date. Staff with international management access can choose **Add profile** to add a learner's profile or **Edit** to update it (never storing a full passport number), and can use **Upload passport scan** (PDF, JPEG or PNG up to 10 MB) or **Open scan** on stored scans. Choose **Show visas** to load a learner's visa records showing country, kind, status, masked reference (**Reference ending …** or **—**), issue and expiry dates, conditions, and the number of files on record. Managers can choose **Add visa** (typing only the last 4 digits of the visa reference; stored references are shown masked as `•••• 1234` only), move a visa through its next allowed step (**Mark applied**, **Mark granted** with issued and expiry dates, **Mark refused**, or **Mark expired**), and use **Upload visa scan** or **Open scan** on stored scans. Opened scan links open in a new tab and expire after a few minutes; if a link expires, choose **Open scan** again to get a fresh one.
- In **Exchange**, filter by **Status** (**Draft**, **Active**, or **Expired**) and **Direction** (**Inbound**, **Outbound**, or **Inbound & outbound**) to view partner agreements with country, credit system, seats per year, and dates. Managers can choose **Add agreement**, **Edit** seats and end date, or advance status (**Activate**, **Mark expired**). Choose **Show enrolments** to load an agreement's enrolments; on an **Active** agreement, managers can choose **Nominate learner** (limited to the direction the agreement allows) and move enrolments through **Accept**, **Start**, **Complete**, or **Withdraw** (after confirming).
- In **Credit transfers**, filter by **Status** (**Requested**, **Approved**, or **Rejected**) to view transfer requests with learner, external institution and course, external and granted credits, rejection reason where rejected, decider and decision time (or **Not decided**), and the number of evidence files. Staff with international management access can choose **Record transfer request** to record a new request with learner, external institution, external course, external credits, optional mapped course, and one or more evidence files (PDF, JPEG or PNG up to 10 MB). Staff with credit transfer decision access can **Approve** (entering granted credits and an optional mapped course) or **Reject** (with a required reason) a **Requested** transfer; a person always makes the decision.
- In **AI checklists**, filter by **Decision** (**Pending**, **Accepted**, or **Dismissed**) to review AI-suggested document checklists. Every checklist is labelled **AI suggestion — a person decides** and shows the learner, destination country, suggested documents with reasons, why the checklist was suggested, decision status, and decider details (or **Not decided**). Managers can **Accept** or **Dismiss** a **Pending** checklist; suggested items are never altered, and nothing is decided without a person's click.

When offline, this screen shows the records saved on this device with a notice; **AI checklists** and every change, upload, and scan open require an internet connection (all write, upload, and scan-open controls are disabled offline).

## Group & franchise

Open **Group & franchise** if your organisation runs a group of institutions and your role may see the group. Only the group's owners and administrators have it by default; others see **No access**.

- **Figures** shows totals for the group, each institution and each campus: learners, attendance, fees, staff and admissions. It never shows a person. A figure built from too few people says **Hidden: fewer than 5 people**. **AI comparisons** are labelled **AI suggestion — a person decides**. People with that right can **Accept** or **Dismiss** one; the answer changes no figure and no setting.
- **Shared catalogue** lists what the group shares, such as fee heads and grading schemes, and which institutions follow the group or keep their own copy. Use **Kind** to filter. Drafts appear only for people who manage the catalogue. They can **Publish** a draft, **Let an institution use it** and **Retire** it. A published item cannot become a draft again, and a retired item stays with the institutions that use it.
- **Group settings** shows the group's values, which ones are **Locked by the group**, and where an institution uses its own value. People who manage settings can **Change** a value, lock it, **Set for one institution** and remove an own value. A value can be locked only when no institution has its own.
- **Franchise** shows agreements and royalty statements. It appears only for people who manage franchises. A wrong statement is never edited: it is marked **Replaced by a correction** and the new one **Correction**. **Issue** sends a draft; **Correct** takes the right fee total of the period, works out the royalty and issues the new statement at once. Paid statements and fixed monthly amounts cannot be corrected here.

This screen needs an internet connection.

## Reports & dashboards

Open **Reports & dashboards**. You see only reports on data that you may read in the rest of NexusCampus; a report that somebody shares with you never shows you more than that. The same holds for places: if your right covers one campus or class, every report counts only that campus or class.

Reports can use daily attendance, enrolment, fees, staff attendance, marks, exam seats, admissions, transport trips and library loans. You see a source only when you may read that part of NexusCampus and it is switched on.

- **Reports** lists your own reports and those marked **Shared with your role**. Each one says which data it uses, its columns, filters and totals. **Includes personal data** marks a report that names people. **Show results** runs the report with the rights you have now and shows its rows; **Hide results** closes them. Rows are not kept. If a report is grouped by date, **Put dates together** shows it for each day, week or month, and a report with nothing but dates also gets a line over time. **Not complete** marks a period that is not over or only partly in the report. If its filters have a first and a last day, **Compare with the days before** adds the figures of the same number of days just before, and the change. Choose a number to see the rows behind it; you see only rows your rights cover, and opening them is recorded. **Export** appears if you may export: it makes a CSV, XLSX or PDF file after asking. If you may manage reports, **New report** makes one that only you see: choose the data, and for each field whether to show it or to work out a sum, average, lowest, highest or count. **Edit** and **Delete** appear on your own reports; a report that a schedule or dashboard uses cannot be deleted. **Share** opens your report to the staff roles you choose; without a role it is private again.
- **Dashboards** shows which reports are on each dashboard and on which websites it may be shown. **Show results** runs one report and draws it as bars, a line, a pie or one number, with a table of all its numbers below. Numbers that a chart would show wrongly, such as two currencies together, are a table only. If you may manage dashboards, **New dashboard** makes one that only you see: add reports and choose how each is shown. **Edit**, **Share** and **Delete** appear on your own dashboards. Sharing a dashboard does not share its reports. **Websites** lists up to five secure addresses that may show your dashboard; people must still sign in there.
- In **Reports**, choose **Export**. Choose **CSV**, **XLSX** for Excel, or **PDF** to make a private file. To print, select **Print** under **File type** and confirm. You need permission to run and export the report. The app checks access and runs the report again. For more than 500 rows, choose a file or narrow the report. Keep printed copies secure.
- **My runs** shows only the reports that you ran, and whether each one is **Waiting**, **Running**, **Done** or **Failed**. **Open the file** opens a file that you made, for seven days; then it is deleted.
- **Schedules** appears if you may manage schedules. It shows when a report is sent, in the schedule's own time zone, and to how many staff. **Pause** stops it for everyone who receives it; **Resume** starts it again from the next planned time. **New schedule** sends a report every day, week or month to the staff you choose; **Edit** and **Delete** change or remove a schedule. Each person is sent what their own rights show. A private report can be sent to its owner only.
- **AI drafts** appears if you may manage reports. Each draft is labelled **AI suggestion — a person decides** and gives its reasons. **Save as report** keeps it under **Reports**, where only you can see it; **Dismiss** turns it down. The AI never runs a report.

This screen needs an internet connection.

## Integrations

Open **Integrations** to see which outside services are connected. You see only the tabs you have the right for.

- **Connections** shows each service, its state, its **Latest syncs** with how many records were added, changed, skipped or failed, and the **Matched fields**. With the right to manage, **Add a service** starts a new one, which stays **Not finished** until an installed adapter passes its test and you enable it. **Disconnect** stops its syncs at once and keeps what was brought in; after that, **Remove** takes it off the list.
- Choose **Installed adapter** and set how long to wait between successful syncs, in minutes. Choose **Test with sample data**. The test uses a sample without personal details. Within ten minutes of success, choose **Enable service**. Test again after changing settings. If no adapter is installed, ask your administrator to configure one. Never enter a password or key in the service name.
- Managers can change the warning interval on a connected service and choose **Save**. **Connections** checks once a minute while open. Look for the most recent successful sync or a warning if the interval has passed.
- **Preview retry** shows the fields for an eligible failed import. Choose **Retry import** once. The option stays hidden for payments, messages, exports and jobs that already processed records.
- **Suggested matches** shows field matches marked **Suggested by AI**. The AI compares field names only. **Accept** or **Dismiss** each one; you can decide only once, and the matched fields do not change by themselves.
- **API clients** lists the programs that may use the API, what each may do and its request limit. Only the last four characters of a secret are shown. **New API client** makes one: tick what it may do, out of what you may do yourself. Its secret is shown once, so copy it before you close the box. **New secret** replaces it at once, **Pause** and **Resume** stop and start the program, and **Revoke** ends it for good.
- **Webhooks** shows where events are sent and whether they arrived. Only the host is shown, because the full address can hold a key. **New webhook** asks for a public address that starts with https:// and for the events to send; its secret is also shown once.

Matched fields cannot be changed here yet. This screen needs an internet connection.

## Marketplace

Open **Marketplace** to see extra modules, themes and language packs.

- **Browse** shows the extensions that passed the review, who publishes them and **What it asks to do**, with the reason. People who may install see **Ask to add** on what is not here yet.
- **Added here** appears only for people who may install or approve extensions. It shows what your institution installed or asked for, what is **Allowed here** and the **Safety review** with its four checks. **No longer offered** marks an extension that was taken out of the marketplace.

**To add an extension**

1. Choose **Ask to add** in **Browse**.
2. Someone who may approve opens **Added here** and chooses **Approve**. Nothing is ticked at first: tick only what it should be allowed to do. A right you do not have yourself cannot be given. **Turn down** needs a reason, and also takes back an approval that is not installed yet.
3. Someone who may install chooses **Install**.

**To use an extension**, choose **Open** next to it in **Browse**. Everyone who may see the marketplace can open what is installed. It opens inside NexusCampus and sees only what your institution allowed and what you may see yourself. It can read, and never change anything. If it can't be opened right now, it was removed, taken out of the marketplace, or could not be checked.

Themes and language packs cannot be opened, and new ones are not offered yet.

**Remove** is always possible. The extension stops at once and loses every right. This screen needs an internet connection.

## Website

Open **Website** to see your institution's public website and its pages.

- **Websites** shows whether the site is **Online**, its languages and its pages. Open a page to read its content and the text shown **In search results:**. Pictures, links and forms are shown as words.
- Only people who edit or publish the website see pages that are not published. Everyone else sees published pages only.
- **AI drafts** appears only for people who edit or publish. Each one is marked **Written by AI**. **Accept** puts it into a draft page (a new page needs a path, such as `/library`), and **Dismiss** leaves everything as it is. You can decide only once. Nothing goes online until a person publishes it.

**With the right to publish**

- Open a draft page and choose **Publish**. It takes the place of the page that visitors see now at the same path; the old one is archived.
- **Take down** removes a page from the website and archives it. The start page can be taken down only while the site is offline.
- **Take offline** hides the whole site, and **Put online** shows it again. A site needs a published start page in its main language.

**With the right to manage the website**, **Change address** sets the site's own name, such as `www.example.org`. It works after Nexus has checked that the name is yours: ask your provider to add the DNS record that Nexus gives you.

**Open the website** shows the site as visitors see it, in the languages it has. Visitors need no account. Families send an enquiry with the form on an admissions page; it appears in **Admissions** like every other enquiry. Pictures are not shown to visitors yet.

**To write a page**

1. Choose **New page** on the site, or open a page and choose **Edit**.
2. Give it a title and add headings, texts, links and contacts. **Move up**, **Move down** and **Remove** change the order. An admissions page gets your enquiry form by itself.
3. Write the title and description for search results, then choose **Save draft**.

A page that is online stays as it is until the draft is published. **Throw away draft** deletes only the draft. If someone else changed the page while you were writing, saving is refused and your text stays open, so you can copy it. Pictures cannot be added here yet. This screen needs an internet connection.

## Mobile apps

Open **Mobile apps** to see your institution's own app.

- **Apps** shows each app, its **Builds** and where each build was released: **For our own testing**, **For invited testers** or **For everyone**. A person always sends a build to the store; nothing is sent by itself.
- **Store pages** shows the texts that people read in the app stores, in each language.
- **Signing keys** appears only for people who manage apps or send releases. It shows which key signs which app. The key itself is never shown.

**With the right to manage apps**

- **Edit** changes the app's name, the name under the icon and the main language, or the texts of a store page. People see the change with the next version.
- **Ask for a build** makes a new version. It must be higher than the last one, and only one build per platform runs at a time. **Stop** ends a build that is under way. When a build fails, the app says why. Apps for iPhone and iPad cannot be built yet.
- **Start using** puts a draft app into use. **Retire** ends an app for good; people who have it keep it.

**With the right to send releases**

- **Send to the store** sends a finished build in your name. **For everyone** can be chosen only after testers had that build. **Take back** works until the store has made it available.
- **Replace** gives an app a new signing key. Tick the box if someone else may have seen the old key: builds signed with it can then no longer be sent.

This screen needs an internet connection.

## Campus servers

A campus server keeps important work going when the internet is down, and sends the changes later. Open **Campus servers** to see yours.

- **Campus servers** shows each server, whether it is **Working**, what **Works without internet** and how many changes are waiting to be sent.
- **Joining requests** appears only for people who manage servers or decide who may join. A second person must approve a server, and a code runs out within a day. Only the last four characters of a code are shown.
- **Sync conflicts** appears only for people who settle them. A campus server can never overwrite a safety record.

**With the right to manage servers**

- **Add a campus server** gives you a joining code. It is shown only once; type it on the server. **New code** makes another one and ends the first.
- **Edit** changes the name and the place. **Remove** takes away a server that never joined.
- **Retire** takes a server out of use for good. If changes are still waiting on it, let them sync first, or tick the box to accept that they may be lost.

**With the right to decide who joins**

- **Let in** or **Turn down** a joining request. Compare the end of the code with the one on the server first. The person who made the code cannot decide it. A server you let in shows **Not reachable** until it reports for the first time.

**With the right to settle conflicts**

- **Keep the central record**, or **Use the campus server's change** where that is allowed. For a safety record only the central one can be kept.

**While the internet is away** and a campus server is there, the top of the app shows **Offline** and how old the data is. Gate,
bus, canteen, card, headcount, handover and emergency entries work as usual and are sent later. You need to have signed in
on this network during the last seven days. Signing in and all other work wait for the internet.

This screen needs an internet connection, because an old copy of a server's state would mislead.

## Cameras

Open **Cameras** to see the recorders and cameras of your campus: gates, corridors, yards, halls, classrooms and buses. Video stays on your school's own recorder, and this page never shows a picture. An administrator switches the module on first.

With the right to manage cameras:

- **Add a recorder:** give a name, the campus, the connection, the address on the school network and the sign-in. Use an account that can only view. The address and the sign-in are stored encrypted and are never shown again; use **Change recorder** to replace them. Internet addresses are not accepted.
- **Add a camera:** open it on its recorder, give the name, the channel and the place. For a classroom choose the room, for a bus the vehicle. Rooms of the kind "Other" are not offered. Look at the picture on the recorder and tick that it shows no private place.
- **Change camera:** change the name or switch the camera off. The place cannot be changed. If the camera moves, switch it off and add it again.

**Problems now** lists what is wrong and since when: a recorder that does not answer, refuses the sign-in or shows the wrong time, and a camera that is offline, covered or has recorded nothing for a day. NexusCampus asks each recorder every 5 minutes. After 10 minutes the people who manage cameras get a notification. Below each recorder you see what it does not report; look at the recorder itself for that. If a recorder stays "Not checked yet", the person who runs your NexusCampus server has to allow the network of the recorders first.

**Who may watch** (with the right to choose viewers) is a second part of the page. Nobody can watch until you choose them by name. A chosen person gets a notification and finds **Watch cameras** on their home page.

- **Choose a person:** pick the campus, the person, the cameras, the days of the week, the hours and the first and last day (a year at most). Teachers and administrators can be chosen, for cameras outside classrooms also gate staff. Parents, learners and other staff are never offered, and you cannot choose yourself. Whoever currently drives a school bus is not offered for classrooms.
- **End access** works at once, also while the person is watching. A choice cannot be changed: end it and choose again. If the role of a person ends, the list says "Cannot watch now".
- **Classroom cameras** are locked at first. Somebody who chooses viewers for the whole school opens **Confirm the local rules**, writes what was checked, and confirms that the rules allow it and that staff, families and learners were told. NexusCampus does not know the law where you are. **Lock classrooms** ends every choice that has a classroom camera.

**Who watched** (with the right to read the log) lists every view: who, which camera, when it began and ended, and why. "Watching now" marks a view that is still open. Nobody can change or delete an entry.

**Incidents** leads from an SOS of a bus, or a visitor refused at the gate, to the recorder. You see it with the right to see cameras and the right that shows you the incident; **Find on the recorder** next to the SOS or the refused visitor opens it.

- Each entry names the camera, the recorder, the channel and the time to look for, with seconds. If the clock of the recorder is wrong, the difference is already counted in.
- If that clock was wrong or corrected after the incident, or the recorder does not tell it, the page says so. Then look well before and after the time. The time of an SOS comes from the phone of the crew.
- "At that moment" says whether the camera was offline, covered or not recording.
- Look on the recorder itself; NexusCampus shows no recorded video. Check in the picture that it is the right moment, then press **Found** or **Not found**. Your name and the time are kept and cannot be changed.
- Look soon: recorders overwrite old recordings.

**Watch cameras** is for the people who were chosen. It shows their cameras, days and hours. Press **Watch** to see one camera live, without sound; opening another one closes the first. The picture stops when you leave the page, when your hours are over, or when the school ends the access. It works on the school network only. Do not photograph or record the picture. If no picture comes, tell your administrator: the camera may be off, or the recorder may not be set up for live pictures.

For live pictures the person who runs your NexusCampus server sets up the video server first. A recorder that is connected by RTSP also needs the **Path of the live picture** from its manual.

Everybody at the school sees **Cameras are in use** on the home page, with the kinds of places, for example entrances and classrooms. This notice cannot be switched off while a camera is in use.

Cameras are never allowed in toilets, changing areas, sick rooms or counselling rooms.

## Smart campus

Open **Smart campus** to see the door readers, sensors and meters on your campus.

Staff with device management and reader supervision can open **Attendance readers**. Start with a new, active reader that has never handled door events. Select the person and reader, enter the **Machine code** and both dates, and choose **Link for attendance**. Check the person and device before confirming. This reserves the device for attendance. Overlapping assignments are refused. To stop a compromised reader, withdraw its certificate.

Gate staff with reader supervision can open **Reader results** under **Visitors & gate**. **Refresh results** shows accepted scans and the time each reached the server. Check attendance by hand if a result is missing. A scan never changes a class mark or authorises pickup.

Staff with device management and door access can use **Door event retention** in **Devices**. Choose **New door events** to set a default or select a listed event to override its duration. Enter **Days to keep visible** and choose **Save**. Time starts at the event. Without a rule, events stay visible. Expiry hides an event from normal lists and preserves the original database record.

Device managers can open **Devices** and use **Device simulator** while online. Choose **Anonymous gate**, **Attendance reader** or **Bus tracker**, then choose a sample set and **Run simulation**. The counts cover three generated examples. No attendance, gate event or bus location is saved. A successful simulation does not confirm that real equipment is connected.

- **Devices** shows whether each device works and its **Latest readings**. People who manage devices also see until when its certificate is valid.
- **Door events** appears only for people who may see them. The list does not say who passed, and nobody can look for a person in it. A fingerprint or face is checked on the reader and never leaves it.
- **Energy ideas** appears only for people who decide on them. The AI suggests, a person decides, and nothing changes by itself.

**With the right to manage devices**

- **Add a device** needs a name, its kind and its serial number. A door reader also needs a campus server to work through. Name devices after places, never after people.
- **Start** gives a new device its first certificate, valid for a year. The technician then puts the key on the device. **New certificate** replaces it before it runs out.
- **Withdraw certificate** cuts a device off at once, for example when a reader was stolen. It can connect again after a new certificate.
- **Retire** ends a device for good, and what it recorded stays. **Remove** is for a device that never started.

**With the right to decide on energy ideas**

- **Accept** or **Dismiss** an idea once. Your name is kept with the decision. Accepting changes no device; someone must still do the work.

This screen needs an internet connection and keeps nothing on your device.

## Sustainability

Open **Sustainability** to see what your institution uses and what that means for the climate.

- **Usage** shows energy, water, waste and travel per period. Travel is always a total of at least five people, never one person's trips.
- **Carbon reports** shows approved reports. People who prepare or approve reports also see drafts, withdrawn reports and a **Text suggested by AI**. Do not quote a report that is not approved.
- **Emission factors** shows what the reports calculate with. Your own factor is used before the general one.

**With the right to prepare reports**

- **Enter usage** adds one total for a period that is over. The same activity cannot be entered twice for the same days. **Remove** takes a typed or imported entry away; what a meter sent stays.
- Meters under **Smart campus** add their usage by themselves a few days after each month. If a meter was replaced or silent, enter the month yourself.
- **Add your own factor** counts from its first day on and ends your earlier one. A factor that a report uses cannot be removed.
- **Make a report** calculates a draft. It counts only usage whose whole period lies inside the report's days.
- **Write the text** yourself, or choose **Use this text** for one that the AI suggests. **Delete the draft** if the entries changed, and make it again.

**With the right to approve reports**

- **Approve** makes a report visible to everyone who may open this screen. It is refused if the entries changed since the draft was made.
- **Withdraw** takes an approved report back for good. A new one can then be made.

This screen needs an internet connection.

## Trust centre

Anyone can read the public trust page at `/trust` without signing in. It holds nothing about any institution or person. Choose English, Hindi or Tamil under **Language**. In the app, open **Trust centre** to see the same information.

- **Service status** shows which parts are **Working**, **Slow** or **Down**, and the **Incidents** with their updates.
- **Certifications** shows which standards are **Certified**, **In progress**, **Planned** or **Expired**. **Download the report** opens a public report. A report under a confidentiality agreement is asked for from Nexus.
- **Who processes data** lists the outside companies, the kinds of data they process and the countries.
- **Where our data is kept** appears only for owners and administrators. It shows your own institution's data and marks anything **Outside your home region**. On your own servers it appears once your administrator has stated where the data stores are.

Only Nexus can change what is shown here. This screen needs an internet connection.

## Alumni & fundraising

Open **Alumni & fundraising** where your institution has enabled it and your role has restricted access to alumni records. Only authorised staff can open this screen; teachers, learners, and guardians do not see the menu entry and see **No access** if they visit the page directly. Each tab loads only when you open it.

- In **Alumni**, filter by **Status** (**Active**, **Unsubscribed**, or **Deceased**) and **Graduation year** to view former learners with graduation year, programme, status, contact consent (**Agreed to contact** or **No contact**), location, and employer. Email addresses and phone numbers appear only when the alumnus has agreed to contact; consenting rows include direct email and phone links.
- In **Events**, filter by **Status** (**Draft**, **Published**, **Cancelled**, or **Completed**) and **Mode** (**In person**, **Online**, or **Hybrid**) to view alumni events with dates and times in your institution's time zone, venue (or **Online**), and capacity (or **No limit**).
- In **Fundraising**, view **Endowment funds** with purpose, a **Restricted** badge where spending is restricted to the fund's purpose, and corpus amount. Below, filter **Campaigns** by **Status** (**Draft**, **Live**, or **Closed**) to view each campaign's linked fund (or **General**), goal, and dates.
- In **Donations** (shown only to roles authorised to manage donations, and audited on every read), filter by **Campaign** and **Method** (**Online**, **Bank transfer**, **Cheque**, or **Cash**) to view gifts with donor name (plus an **Anonymous** badge when the donor asked to stay anonymous in public recognition), campaign or fund, amount, received date, receipt number (or **Receipt pending**), and **Refunded** date where refunded.
- In **AI outreach**, every suggested segment and draft is labelled **AI suggestion — a person decides**. Filter **Donor segments** by **Decision** (**Pending**, **Accepted**, or **Dismissed**) to see each segment's consenting alumni count, reasons, decision, and decider details (or **Not decided**). Under **Appeal drafts**, view each draft's campaign, language, subject, reasons, decision, and decider details, and choose **Show draft** to read the draft text.

This screen requires an internet connection: when offline, **Needs a connection** appears and nothing is stored on the device. All changes require a connection.

- Alumni managers use **Add alumnus** and **Edit**. Use **Record consent to contact** only after the alumnus has agreed, and **Withdraw consent** when they withdraw it. Changing an alumnus to **Unsubscribed** or **Deceased** clears consent. Confirm deceased status before saving.
- Alumni managers use **Add event**, **Edit**, **Publish**, **Complete** and **Cancel event**. An in-person or hybrid event needs a venue.
- Donation managers use **Add fund**, **Add campaign**, **Edit**, **Make live** and **Close campaign**. Enter amounts in major currency units.
- Donation managers use **Record gift** for bank transfer, cheque or cash gifts received offline, and **Refund** to confirm a reversal. Online payments cannot be recorded by hand.
- Donation managers decide AI suggestions using **Accept**, **Dismiss**, **Edit and accept** or **Reject**. Accepting sends nothing.
- To send an accepted or edited draft, choose **Send appeal** and who gets it: **All alumni who agreed to be contacted**, or one accepted segment. The campaign must be live. The text goes out by e-mail once and cannot be called back. It reaches only alumni who agree to be contacted at that moment, and notices they switched off stay off. Afterwards the draft shows who sent it, when, and how many people it reached. Alumni who agreed but are not linked to a person record get nothing; the draft says how many.
- A refund and its ledger entry are two steps. Staff who may also post in **Accounting** see **Post refund to ledger** on a refunded gift. Choose the account the gift was booked to and the account the refund was paid from. One journal entry is added, dated the day of the refund; it cannot be changed. The gift then shows **Refund is in the ledger**. Recording a gift does not add a ledger entry by itself.

The lists show 25 rows at a time; turn pages below them.

## Install the app, offline and updates
- **Install:** when your browser offers it, an install button (download icon) appears in the top bar. Choose it to add NexusCampus to your device like an app. The button only shows when installation is possible and disappears once installed.
- **Working offline:** after the first visit, a "Ready to work offline" message confirms the app itself is saved on this device, so it opens without a connection. What data you can read offline follows each module's offline level; private settings (L0) still need a connection.
- **A blank page:** if your browser drops a part of the app while it starts, the page reloads once by itself. If it stays blank, check the connection and reload it.
- **Updating:** when a new version has downloaded, a notice says "A new version of NexusCampus is ready." Choose **Reload** to switch now, or **Later** to keep working; the new version starts the next time all app tabs are closed.

## Installing NexusCampus on your own server

Your IT team runs one command: `deploy/compose/scripts/install.sh` (Windows: `install.ps1`). It sets up sign-in,
encryption keys, the database and the app, and prints the address to open. Running it again starts NexusCampus after a
restart or installs an update without losing data. See `deploy/compose/README.md` for real web addresses, backups and
removal. Large sites that run Kubernetes can use the Helm chart instead (`deploy/helm/nexuscampus/README.md`).

- After setup, the master key of the key vault is switched off; your IT team keeps only the unlock key and can create a
  new master key with it when they need one.
- Your server never accepts connections from Nexus. If your IT team pairs it with Nexus (optional), it only sends
  health counts and fetches signed updates. Signed instructions from Nexus (for example a support access request)
  are **off** until your institution switches them on (`NEXUS_AGENT_COMMANDS=on`), and never reach an install with no
  internet.

### Install & updates

Menu **Install & updates** (administrators; only in an install on your own servers — in the demo, Apex Coaching).

- **Licence**: state (**Active**, **Grace period**, **Read only**, **Expired**, **Revoked**), edition, when support ends,
  and **Learners** and **Campuses** used of your limit. The licence is checked on your server, without calling us.
- **Updates**: the next version, **Security fix** when it has one, **Signature valid** (never install one marked
  **Signature not valid**), where it comes from (online or an offline bundle) and whether your support covers it.
- **Backups**: each backup and export, always encrypted with your keys before it is written.
- **Health reports & support diagnostics**: whether health reports (counts and timings only, never names) are on, and
  each diagnostic bundle. Bundles have personal data removed, and nothing is sent until an admin approves it.
  - On a bundle **Waiting for your review**, press **Review**: it shows exactly the text Nexus support would receive.
    Then press **Approve sending**, or **Discard** and confirm with **Yes, discard**. Neither can be undone. If another
    admin decided first, the window says so; close it and check the list. Reviewing needs a connection to your
    install. The decision appears in **Audit & privacy** with the reviewing admin, bundle ID and time.

### Reader duty
In **Smart campus**, open **Reader duty** and choose an active attendance reader. Administrators with supervision access choose the **Person in charge**, select **Approved backups** and choose **Save assignment**. Staff need access to the reader’s campuses and the Smart campus screen.

Use **Hand over** to pass responsibility to an approved backup. If the person in charge is absent, an approved backup can choose **Take over**. The previous holder becomes a backup. The school queues a private push notice for both people and the administrator. Delivery depends on notification settings. Refresh if someone else changed the duty.

The current holder can check the latest 20 scans, choose a person and date, then use **Record missed scan** or **Record incorrect scan**. The latter requires a scan that day. These online findings appear in **Recent actions**. They leave the register, original scans and pickup decisions unchanged.

### Reader trial week
The person in charge can open **Reader duty**, select a reader and set **First day of trial**. You need access to learner names and attendance for the class. Keep marking attendance by hand. The comparison covers that date and the next six local dates. It shows enrolled learners with a matching reader link and either a scan or a submitted daily manual mark.

**Missing entry scan** means the register shows present or late without an entry tap. **Check scan against the roll** means there was a tap without a corresponding on-site mark on the submitted roll. **No submitted manual mark** means there is a scan but no closed daily mark. **Possible duplicate tap** flags consecutive taps in the same direction. Compare the scan and receipt times for clock or connection problems. Nothing here changes the register or pay.

### Check arrivals
Staff who can take a class roll can choose **Check arrivals** on that roll. Sync pending marks first. The check compares completed inbound bus trips, learner gate entries and attendance reader entries against the class roll. It uses only available records. A boarded learner without confirmed arrival needs a follow-up. A recorded arrival without a class mark stays pending while the roll is open. A recorded arrival with a manual absence is shown separately.

Check the facts with staff before changing attendance. A manual present, late, remote, leave or excused mark clears the warning. The comparison never changes attendance or authorises collection.

### Stop locations on the map
Transport managers open **Transport**, **Routes** and choose **Edit** on a route. For each stop, type the latitude and longitude, or choose the button to set the stop on the map and select the place. The other stops of the route are shown too. Stops without a place are listed above the routes; they are left out when the closest stop is worked out until a place is set.

The map is stored on your own installation. Nothing about your stops or buses is sent to an outside map service. If no map is installed, the screen says so and typing the place still works. Your technical team adds the map file (see "Map data" in the installation guide).

### Live bus map
Open **Transport** and choose **Live map** while online. It shows the buses that are on a trip now, on the map and in a list, and updates by itself every 15 seconds.

- **Transport managers** see every running bus of the campuses they manage. Each stop shows **Passed**, **Expected** with a time, or **Planned** with the timetable time. **On time** changes to a delay from 10 minutes. The box at the top lists buses that are late or send no signal. With more than one bus, choose **Show the stops of** a bus to see its stops on the map.
- **Families** see only the bus of their own child, with the child's own stop, and only while the trip runs. When the signal drops, **Last position** shows when the bus was last seen and no expected time is given.
- Expected times are estimates from the timetable and the bus's own progress. Stops without a place are left out.
- Late and silent buses are never announced to families by themselves. To tell them, send a delay alert from the trip in **Trips**. Managers see the warnings on this page only; there is no push message to the office yet.

To follow a trip again, managers open it in **Trips** and choose **Replay this trip**. Choose **Play** or move the slider. Positions that have expired are not in the replay.

### Bus position sources
Transport managers open **Transport**, **Vehicles** and choose **Bus position** on a vehicle. Set the **Main source** and, if wanted, a **Backup source**: **Fitted tracker**, **GPS company feed**, **Driver's phone** or **Phone of staff on the bus**. The backup is used when the main source has been silent for the seconds you set. **In use now** shows which source is sending on the running trip. Positions are recorded only during a trip.

A fitted tracker or a GPS company feed first needs its public certificate from the installer or your technical team. Paste it and choose **Register**, or **Cut off** to stop accepting it. A GPS company feed also needs a connector installed for it.

You can set how many days new positions are shown. For one recorded position, open the trip and choose **Set how long to show**. A position that is hidden cannot be shown again.

Drivers and attendance staff open **My bus duties** during their trip and choose **Start sharing as driver** or **Start sharing as staff**. The phone shows **Sharing this phone's position** the whole time. Keep that screen open: sharing stops when you leave it, choose **Stop sharing**, or the trip ends. As a backup the phone waits and sends nothing while the main source works.
