# Stage 9 review build — walkthrough

Demo data in the browser: nothing is sent, and reloading the page puts everything back. Start it from the repository root and
open the address it shows (`http://localhost:4173`). Stop it with Ctrl+C.

```sh
fnm exec --using=24 -- pnpm --dir frontend review:start
```

A demo bus is on the road at **Riverside** (on time) and **Northbridge** (12 minutes late). It starts with the page, reaches
its last stop after 11 minutes and then goes silent on purpose. Reload to start again. Around midnight there is no demo bus.

## Walkthrough

| # | Sign in as | Open | Do and check |
|---|---|---|---|
| 1 | Administrator, Northbridge | **Transport**, **Live map** | The bus moves by itself, one bus needs attention because it is late, expected times stand beside each stop. Wait until it goes silent |
| 2 | Same | **Transport**, **Trips** | Open the running trip and choose **Replay this trip** |
| 3 | Same | **Transport**, **Routes** and **Vehicles** | Set the place of a stop; choose **Bus position** and a main and a backup source |
| 4 | Administrator, Riverside | **Transport**, **Bus dispatch**, **Pickup changes today** | Send another bus, look at a pickup change asked by a family |
| 5 | Teacher, Riverside | **Transport**, **My bus duties** | The list of the bus, marks, the check before leaving, the empty bus check |
| 6 | Guardian, Riverside | **Transport** | Only the bus and stops of the own child; bus messages; ask for another pickup today |
| 7 | Administrator, Riverside | **Trips & consent** | Open a trip: what is still missing before it can start, attendance points, buses and groups, rooms, rest stops, someone who joins or leaves on the way |
| 8 | Same | **Visitors & gate** | Who is inside, the register as a file, a late slip, **Gate pickup** |
| 9 | Same | **Smart campus** | **Device simulator**, **Attendance readers**, **Reader duty**, **Reader trial week** |
| 10 | Same | **Integrations** | Set up a connector, test it with a sample, see the warning when one is silent |
| 11 | Teacher, Riverside | **Attendance** | Differences between bus, gate and class: nothing is changed by itself |
| 12 | Any | — | Repeat two rows on a phone, one in the dark theme, and one in Hindi (Riverside) or Tamil (Apex) |

## What the demo cannot show

- **Streets on the map.** Map data is downloaded per region by the person who runs the installation, so the demo draws the stops
  and the bus on an empty ground, or lists them.
- **Real devices.** Readers and trackers are simulated; the steps for the real test are in
  [STAGE-9-DEVICE-TEST.md](STAGE-9-DEVICE-TEST.md) (NEX-848 stays open).
- **Messages.** Families see them inside the demo only. No push, SMS or e-mail is sent.
- Not built: warnings about speed and leaving the route, and a message to the office when a bus is late or silent. The office
  sees both on the live map.

## Feedback

| Date | Row | What to change | Task |
|---|---|---|---|
| | | | |
