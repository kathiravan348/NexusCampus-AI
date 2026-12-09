# Stage 5 review build — walkthrough

## Run the review build

From the repository root, start the demo with the installed frontend dependencies.

```sh
fnm exec --using=24 -- pnpm --dir frontend review:start
```

Open the local address shown in the terminal. Pick a demo institution and role. Use **Switch user** to try the next role and **Switch institution** to return to the institution picker. Stop the preview with Ctrl+C.

For each role in the table below, open every Stage 5 menu item listed for that role and follow its row in **Screen walkthroughs**. Check the page heading, **Demo data. Nothing on this screen is real.**, and the actions expected for the role. Repeat at 360 px using the menu button, check light and dark, and try Hindi on Riverside and Tamil on Apex. Record any raw message keys, clipping or unexpected access in the [Stage 5 feedback sheet](STAGE-5-FEEDBACK.md).

Run the automatic checks from the repository root.

```sh
fnm exec --using=24 -- pnpm --dir frontend e2e
```

With installed Chrome on Windows, set `$env:NEXUS_E2E_CHROME = '1'` first if the bundled browser is unavailable. Open `frontend/playwright-report/index.html` for the results. Desktop and 360 px open each of the 19 demo sign-ins and visit its own menu. The suite also checks offline behavior, languages, pseudo-locale, accessibility and the Control preview.

## Menus by institution and role

The module IDs link the menu table to the screen walkthroughs. The nine common entries for administrators are **HR & recruitment**, **Payroll**, **Staff attendance & leave**, **Appraisal & development**, **Inventory & assets**, **Procurement & vendors**, **Facilities & bookings**, **Service desk**, and **Archive & statutory returns**. Teachers see the seven common entries other than HR and the archive. Guardians have **Service desk**. Learners have **Facilities & bookings** and **Service desk**.

| Demo sign-in | Administrator | Teacher | Guardian | Learner |
|---|---|---|---|---|
| Little Steps — early years | Nine common entries | Seven common entries | M63 | — |
| Riverside Education Group | Nine common entries, M87, M90 | Seven common entries, M90 | M63, M87, M90 | M59, M63, M87, M90 |
| Riverside School — K–12, North and South campuses | Same group sign-in and menu | Same group sign-in and menu | Same group sign-in and menu | Same group sign-in and menu |
| Northbridge University — higher education | Nine common entries, M51, M71, M72, M87, M89, M90 | Seven common entries, M51, M71, M72, M89, M90 | M63, M87, M90 | M59, M63, M87, M90 |
| Apex Coaching — test prep | Nine common entries, M87 | Seven common entries | M63, M87 | M59, M63, M87 |
| Harmony Music Academy — skills | Nine common entries | Seven common entries | M63 | M59, M63 |

Riverside School is inside the Riverside Education Group demo tenant and uses that tenant's menu. In a standalone K–12 tenant with the mock plan, M51, M72, M87, M89 and M90 are available to the appropriate roles alongside the common modules. Use Northbridge for the live demo paths for cover, accreditation and labs. The vocational type has no demo sign-in, so its menu availability cannot be exercised here.

## Screen walkthroughs

| Menu item | What to open and check |
|---|---|
| M47 **HR & recruitment** | Administrator opens **Staff** and **Onboarding tasks**, then **Positions** and **Recruitment → View applicants → View applicant**. Look for the retention date, restricted applicant contact details and **AI suggestion — a person decides** on CV screening. Read the reasons before **Accept** or **Override**. The human decision leaves the applicant's stage as it was. Confirm other roles have no HR or applicant views. |
| M48 **Payroll** | Administrator opens **Pay runs** and a run, then checks **AI anomaly flags**, filing status and bank-file details. A person decides each flagged suggestion before proceeding. Teacher opens **Payslips** and sees their own published slips only. Confirm a teacher cannot see other people's pay or bank-file details, and has no pay-run controls. Payroll requires a connection. |
| M49 **Staff attendance & leave** | Teacher opens **Attendance** and checks the current shift, attendance days and clock events, then opens **Leave** for their own balances and requests. Administrator uses **Staff member** to see the records they can manage and opens **View details** on a leave request. Check that sensitive reasons appear only where the role may see them. Try **Clock in** or **Clock out** offline and a leave action while disconnected. |
| M50 **Appraisal & development** | Teacher opens **Goals**, **Observations**, **Reviews** and **Development**. Check own goals and reviews and observations shared with them. Administrator uses the staff selector, opens the relevant review, and reviews an AI suggestion before accepting or overriding it. Check that restricted appraisal comments are unavailable offline. |
| M51 **Substitute & cover** | At Northbridge, administrator opens **Cover requests**, reviews alternatives and their reasons, and checks **Load & rules**. Teacher opens **My cover**, checks assigned duties and tries **Mark done** offline on an eligible assignment. |
| M57 **Inventory & assets** | Open **Stock**, then **Assets → View details** and **Counts & audits → View details**. Administrator reads **Reorder suggestions** in **Stock** and checks the **AI suggestion — a person decides** label, reasons and any recorded decision. Compare the teacher's view of stock, assets and counts with the manager view. The prototype gives read access to stock counts. |
| M58 **Procurement & vendors** | Teacher opens **Requisitions → View details** for their own requisitions. Administrator opens that detail panel to see **Vendor quotes** and **AI quote comparison**, then checks **Orders & receipts** and **Invoices & matching** for quantity or amount differences. Check that manager-only sections stay hidden from the teacher. |
| M59 **Facilities & bookings** | Open **Bookings** and check room, time and status. Teacher opens **Maintenance → View details** on tickets they raised. Administrator sees the institution's tickets and **Plans**, and reads the **AI triage** suggestion, reasons and decision status. Learner uses the booking view. Booking and maintenance screens in this prototype are read-only. |
| M63 **Service desk** | Each role opens **My requests → View details** and checks that only their requests are listed. Draft a request or complaint and try saving it offline. Grievances require a connection. Administrator opens **All requests**, checks anonymous grievance visibility, and decides whether to use an AI suggestion on an ordinary request. |
| M71 **Research & grants** | At Northbridge, open **Projects → View project details**, then **Grants** and **Publications**. Teacher sees the projects they can read. Administrator checks **Budget lines** and **Ethics**. Review a submission or decision and confirm that the app records it for the institution. |
| M72 **Accreditation & inspection** | At Northbridge, open **Frameworks → View criteria** and **Self-study reports → View sections**. Teacher sees active frameworks, accepted evidence and approved or submitted reports. Administrator opens **Link evidence**, reviews an **AI suggestion**, edits a drafting section and tries **Approve** while an **AI draft** awaits review. A person must review each AI draft first. Evidence and report text remain available offline only during the session in which it was loaded. |
| M87 **Scholarships & aid** | Guardian or learner opens **Applications → My applications**, chooses **Apply**, and checks the selected learner and programme before saving a draft. Administrator opens **All applications → View details**, reviews the means test and the AI eligibility suggestion, then checks **Awards & sponsors**. Only the manager's separate decision can award aid. |
| M88 **Archive & statutory returns** | Administrator opens **Archive → View details → Versions** and checks retention and **Place legal hold**. In **Statutory returns**, open a run, choose **Validate** and read the **Validation issues**. Check that a submitted run is read-only apart from recording an outcome. |
| M89 **Labs, workshops & equipment** | At Northbridge, open **Safety & equipment** for safety logs, risk checks and equipment calibration results. In **Practical sign-off**, check the relevant entries and try **Sign off** offline when your role may record it. Rejection requires a connection. |
| M90 **Governance & policies** | Open **Policies → Versions**. A guardian can read policies. A teacher or learner can **Acknowledge** an eligible version offline. Staff with governance access can open **Meetings → View details** and see the agenda and approved minutes. Administrator can approve a policy version or minutes, and reviews any proposed AI summary before recording a decision. |

## Connection and privacy checks

- Open a page before disconnecting. Cached lists stay available where supported and show **Last synced** where the page supplies it. Online-only actions show **Connect to save**, **Connect to make changes**, or another connection notice. On reconnection, confirm an action becomes available only to a role with permission.
- The Stage 5 menu entries are L0 or L1. Individual offline actions queue from L1 pages for staff clock events (M49), own cover completion (M51), requests and complaints (M63), practical entries and sign-off (M89), and policy acknowledgements (M90). Check a queued label while offline and confirm each item sends once after reconnection. The **Sync centre** shows pending work and the last sync state.
- Run each privacy check with at least one authorised role and one role with narrower access. Confirm teachers and families only see records they may read. Pay, applicants, appraisal comments, leave reasons and grievance details need particular attention.
- The review uses fictional demo data and mock AI through Nexus Assist (M11). Decisions and approvals are recorded for the demo institution. Actual transmission to a sponsor, authority, bank or statutory body happens outside the prototype.
