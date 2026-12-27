# Stage 10 review build — walkthrough

Demo data in the browser: nothing is sent, and reloading the page puts everything back. Start it from the repository root and
open the address it shows (`http://localhost:4173`). Stop it with Ctrl+C.

```sh
fnm exec --using=24 -- pnpm --dir frontend review:start
```

## Walkthrough

| # | Sign in as | Open | Do and check |
|---|---|---|---|
| 1 | Administrator, Riverside | **Home** | **Needs your attention** opens the work behind each line; **Your institution at a glance** shows four figures and what changed |
| 2 | Same | **Home**, **Choose my numbers** | Choose three numbers and turn on **Weekly summary**; they appear under **My numbers** |
| 3 | Same | **Dashboards** | Two trends, each with its numbers in a table below |
| 4 | Same | **Admissions**, **Fees**, **Library**, **Payroll**, **Transport** | The few numbers that matter there, above the work; in **Fees**, **Show over time** opens a chart |
| 5 | Same | **Reports & dashboards** | **Show results** of **Collections by fee head**, then choose a number to see the rows behind it. In **New report**, compare with an earlier time |
| 6 | Same | **Cameras** | Recorders and cameras, **Problems now**, and what each recorder does not report |
| 7 | Same | **Cameras**, **Who may watch** | Choose a person. Parents, learners, drivers and yourself are not offered. A classroom stays locked until the local rules are confirmed |
| 8 | Same | **Cameras**, **Who watched** and **Incidents** | The log cannot be changed; a refused visitor leads to the camera, the recorder and the time to look for |
| 9 | Teacher, Riverside | **Home** | **Your teaching at a glance**; **Watch cameras** with the cameras, days and hours. **Watch** is there only at the chosen times, Monday to Friday 07:30–16:00 |
| 10 | Guardian, Riverside | **Family** | **Needs your attention** and **At a glance** for each child; **Ask for leave** |
| 11 | Administrator, Riverside | **Attendance**, **Learner leave** | Approve or reject a request |
| 12 | Any | — | Repeat two rows on a phone, one in the dark theme, and one in Hindi (Riverside) or Tamil (Apex) |

## What the demo cannot show

- **A live picture.** It needs a recorder and the video server of an installation. The steps for the real test are in
  [STAGE-10-DEVICE-TEST.md](STAGE-10-DEVICE-TEST.md) (NEX-871).
- **The home pages of accountants, transport staff and gate staff.** The demo has no such person. Tests cover them, and they use
  the same cards as the other homes.
- **An SOS of a bus** in the list of incidents. The demo has a refused visitor only.
- **The weekly message.** It is sent on Mondays by the server.

## Feedback

| Date | Row | What to change | Task |
|---|---|---|---|
| | | | |
