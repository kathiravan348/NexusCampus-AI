# Stage 10 — Test with a real camera and recorder (NEX-871, part 2)

The whole path is proven with a pretend recorder and video server (`backend/tests/db/stage7/test_m92_camera_day.py`) and once
live with a test picture. This page is for the same test with real equipment. Allow about two hours. Point the test camera at a
wall or an empty yard, never at children, and use staff who agreed to take part.

## Before you buy or connect anything

Ask the seller, or look in the manual:

1. Does the recorder speak **ONVIF**, with a user account for it? Without ONVIF it can still show pictures by **RTSP**, but
   NexusCampus then learns less about problems.
2. Can a camera send **H.264** (also called AVC) on its second, smaller stream? A stream that is H.265 only shows no picture.
3. Can an account be made that may only look, not change settings?

## You need

- A recorder with at least two cameras, on the school network, with its time set right.
- An installation with M92, M60 and M52 on, and its server on the same network. In `.env`: `NEXUS_CAMERA_NETWORKS` with the
  network of the recorder and `NEXUS_VIDEO_HOST` with the private address of the server; then run the install script again
  (`deploy/compose/README.md`). UDP port 8189 of the server is open for the school network only.
- An administrator, a teacher and a parent account, a laptop on the school network and a phone on mobile data.

## A. Recorder and cameras

| # | Do | You must see |
|---|---|---|
| A1 | **Cameras**, **Add a recorder** with the view-only account | The recorder is saved; address and sign-in are not shown again |
| A2 | Wait 5 minutes | It works, with the time of the last check and what the recorder does not report |
| A3 | Add a camera on channel 1 (entrance) and one on channel 2 (corridor) | Both in the list. Compare with the recorder: channel 1 is really camera 1 |
| A4 | Pull the cable of camera 2 for 15 minutes | **Problems now**: camera offline, with the right start; a message to the people who manage cameras |
| A5 | Cover camera 1 with a cloth for 15 minutes | Covered, or the page says that this recorder does not report it |
| A6 | Set the clock of the recorder 3 minutes ahead | After the next check: wrong clock, 3 minutes ahead |
| A7 | Change the password on the recorder | The recorder refuses the sign-in. **Change recorder** repairs it |

## B. Watching

| # | Do | You must see |
|---|---|---|
| B1 | Teacher, before being chosen | No **Watch cameras** on the home page |
| B2 | **Who may watch**: choose the teacher for camera 1, today, the hours of now | The teacher is told, and sees **Watch cameras** |
| B3 | Teacher on the laptop: **Watch** | The picture within 10 seconds, no sound. Note the delay to real life |
| B4 | Administrator: **End access** while the teacher watches | The picture stops at once, and the page says why |
| B5 | Choose again with hours that end in 5 minutes, and watch | The picture stops when the hours end |
| B6 | The same teacher on the phone with mobile data | No picture |
| B7 | Parent account | No camera page and no way to watch, only **Cameras are in use** on the home page |
| B8 | Try to choose a classroom camera | Locked until the local rules are confirmed |
| B9 | **Who watched** | Every view of B3 to B5 with person, camera, times and the reason it ended |

## C. From an incident to the recorder

| # | Do | You must see |
|---|---|---|
| C1 | Set the clock of the recorder right, wait 5 minutes, then **Visitors & gate**: refuse a test visitor while somebody walks past camera 1 | **Find on the recorder** beside the refused visitor |
| C2 | Open it and look on the recorder at the time shown | The person walks past within 10 seconds of that time. The page says that the clock was corrected, because of A6 |
| C3 | Press **Found** | Your name and the time |

## D. Privacy

| # | Do | You must see |
|---|---|---|
| D1 | Search the logs of the server for the address and the user name of the recorder: `docker compose logs api worker` | Nothing. The log of the video server itself may name the address |
| D2 | Look for video files on the server | None: NexusCampus records nothing |
| D3 | Look at the settings of the recorder | Unchanged |

## Results

One row per step that did not go as described.

| Date | Recorder and camera (model, software version) | Step | What happened | Fixed in |
|---|---|---|---|---|
| | | | | |

Also note: the delay of the live picture, what the recorder does not report, and how long it keeps recordings.
