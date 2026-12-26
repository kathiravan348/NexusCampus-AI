# Stage 9 — Test with a real reader and tracker (NEX-883)

The whole path is proven with signed simulated devices (`backend/tests/db/m80/test_device_day.py`). This page is for the
same test with real equipment. Allow about two hours, and use a test bus and staff who agreed to take part, not children.

## Before you buy or connect anything

NexusCampus accepts messages signed with the device's own key (ES256, `docs/guides/api/enterprise/m80.md`, Device gateway).
Most readers and trackers on the market speak their maker's own language and **cannot do this by themselves**. Ask the seller:

1. Can the device, or the maker's software, send its records to an address we choose (HTTP or a file)?
2. Is there a written description of that format, free to use?
3. Reader: can it send only the result (person number, time, in or out), with fingerprints and faces staying inside it?

With three times yes, a small translator between the device and NexusCampus is needed. It is a task of its own, once the
model is known. Without a translator, a driver's phone already works as a bus position source.

## You need

- An installation with M52, M60 and M80 on, reached over HTTPS, and a computer with the `nexus-device` command and the owner
  database address.
- A person who manages devices and supervises readers, one who manages transport, one guardian account with a child on the route.
- The device clocks set to the right time. More than 5 minutes ahead is refused.

## A. Attendance reader

| # | Do | You must see |
|---|---|---|
| A1 | **Smart campus**, **Devices**, **Add a device** (door reader), then **Start** | The device has a certificate date |
| A2 | `uv run nexus-device export DEVICE FOLDER`, put the files on the device or its translator, delete the folder | The same command a second time is refused |
| A3 | **Attendance readers**: link two staff members with the machine's own number for them. Do this before the first tap | Both names in the list |
| A4 | **Reader duty**: put one person in charge, one as backup | Both are told |
| A5 | Both people tap in, and one taps out | Three scans under **Reader results**, with the right names and times |
| A6 | Someone who is not linked taps | No scan appears |
| A7 | Unplug the network, tap twice, plug it in after 10 minutes | Both scans arrive once, with the time of the tap |
| A8 | Compare a week of scans with the attendance marked by hand | Differences are listed; no mark changed by itself |
| A9 | **Withdraw certificate**, then tap | Nothing arrives any more |

## B. Bus tracker

| # | Do | You must see |
|---|---|---|
| B1 | **Transport**, **Routes**: set the place of every stop | No stop is listed as missing a place |
| B2 | **Vehicles**, **Bus position**: main source **Fitted tracker**, backup **Driver's phone**, silence 120 seconds | The choice is saved |
| B3 | Paste the tracker's public certificate and choose **Register** | The tracker is shown as registered |
| B4 | Let the bus stand with the tracker on, before the trip starts | No position anywhere |
| B5 | Start the trip and drive the route | **Live map**: the bus moves, stops change to **Passed**, expected times are close to the real ones |
| B6 | Open the guardian account | Only this bus and the child's own stop |
| B7 | Cut the tracker's power for 5 minutes; the driver shares the phone's position | **No signal**, then the phone takes over |
| B8 | Switch the tracker on again | **Fitted tracker** is in use again |
| B9 | End the trip and keep driving | The bus leaves the live map, no new position, the guardian sees nothing |
| B10 | Open the trip and choose **Replay this trip** | The way that was driven |
| B11 | **Bus position**: choose **Cut off** for the fitted tracker | Nothing arrives any more |

## Results

Fill in one row per step that did not go as described, and the date and device for the whole test.

| Date | Device and model | Step | What happened | Fixed in |
|---|---|---|---|---|
| | | | | |

Also note: largest difference between expected and real arrival, longest gap between two positions, and how many of the taps
were missed.
